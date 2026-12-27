import { createHash } from 'node:crypto'
import type { Db, Queryable } from '../db'
import { classifyFamily, classifyLevel, extractJobSkills, extractYears, isVagueTitle, parseLocation } from '../../shared/extract'
import { closure } from '../../shared/taxonomy'
import { BOARDS, fetchBoard, fetchJson, newLane, type Board, type RawJob } from './sources'
import { isOld, matcher, type JobFilters } from '../../shared/filter'
import { openJobs } from '../jobs'

/** Bump when extraction rules change, so unchanged postings are read again. */
const EXTRACTOR_VERSION = 6

export interface SourceResult { company: string; ok: boolean; fetched: number; kept: number; added: number; updated: number; closed: number; error?: string }

/** Turns a raw posting into a row, or null if it isn't a tech job in India. */
export function normalise(raw: RawJob, company: string) {
  const family = classifyFamily(raw.title)
  const place = parseLocation(raw.location)
  if (!family || !place.india) return null
  const skills = extractJobSkills(raw.text, company, raw.title)
  // "Engineer" alone also means brakes and chip layout, so a vague title needs proof in the text.
  if (skills.length < (isVagueTitle(raw.title) ? 3 : 1)) return null
  const years = extractYears(raw.text, raw.title)
  const remote = raw.remote || place.remote
  return {
    external_id: raw.externalId, title: raw.title, family, level: classifyLevel(raw.title, years?.min ?? null, raw.entry),
    min_years: years?.min ?? null, max_years: years?.max ?? null,
    location: place.cities.length ? place.cities.join(', ') : remote ? 'Remote, India' : 'India',
    cities: place.cities, remote, url: raw.url, description: raw.text, posted_at: raw.postedAt,
    skills,
    content_hash: `v${EXTRACTOR_VERSION}:${createHash('sha256').update(JSON.stringify(raw)).digest('hex')}`,
  }
}
const isEarly = (j: { level: string | null; min_years: number | null }) => j.level !== 'senior' && (j.min_years ?? 0) <= 3
/** Boards whose postings each cost a request of their own. */
const readsOneByOne = (b: Board) => b.ats === 'smartrecruiters' || b.ats === 'eightfold'
type JobRow = NonNullable<ReturnType<typeof normalise>>

/** Writes one company's board. Each board is its own transaction, so one bad source can't undo another. */
export async function storeBoard(db: Db, board: Pick<Board, 'slug' | 'name'>, rows: JobRow[], fetched: number, unchanged: string[] = []) {
  const listed = [...rows.map((r) => r.external_id), ...unchanged]
  return db.tx(async (q) => {
    const { rows: [company] } = await q.query<{ id: number }>(
      'insert into companies (slug, name) values ($1, $2) on conflict (slug) do update set name = excluded.name returning id', [board.slug, board.name])
    const known = new Map((await q.query<{ external_id: string; content_hash: string }>(
      'select external_id, content_hash from jobs where company_id = $1', [company!.id])).rows.map((r) => [r.external_id, r.content_hash]))
    const changed = rows.filter((r) => known.get(r.external_id) !== r.content_hash)

    if (changed.length) {
      const { rows: ids } = await q.query<{ id: number; external_id: string }>(`
        insert into jobs (company_id, external_id, title, family, level, min_years, max_years, location, cities, remote, url, description, posted_at, content_hash)
        select $1, r.external_id, r.title, r.family, r.level, r.min_years, r.max_years, r.location,
               array(select jsonb_array_elements_text(r.cities)), r.remote, r.url, r.description, r.posted_at, r.content_hash
        from jsonb_to_recordset($2::jsonb) as r(external_id text, title text, family text, level text, min_years int, max_years int, location text,
             cities jsonb, remote boolean, url text, description text, posted_at timestamptz, content_hash text)
        on conflict (company_id, external_id) do update set
          title = excluded.title, family = excluded.family, level = excluded.level, min_years = excluded.min_years, max_years = excluded.max_years,
          location = excluded.location, cities = excluded.cities, remote = excluded.remote, url = excluded.url, description = excluded.description,
          posted_at = excluded.posted_at, content_hash = excluded.content_hash
        returning id, external_id`, [company!.id, JSON.stringify(changed)])
      const idOf = new Map(ids.map((r) => [r.external_id, r.id]))
      await q.query('delete from job_skills where job_id = any($1::int[])', [ids.map((r) => r.id)])
      const skills = changed.flatMap((r) => r.skills.map((k) => ({ job_id: idOf.get(r.external_id), skill: k.slug, required: k.required, grp: k.grp })))
      await q.query(`insert into job_skills (job_id, skill, required, grp)
        select * from jsonb_to_recordset($1::jsonb) as r(job_id int, skill text, required boolean, grp int)`, [JSON.stringify(skills)])
    }

    // Everything still listed is open, including postings that had closed and came back.
    await q.query('update jobs set last_seen = now(), closed_at = null where company_id = $1 and external_id = any($2::text[])', [company!.id, listed])
    // An entirely empty board is far more often an outage than a hiring freeze, so nothing is closed on that evidence.
    const closed = fetched === 0 ? 0 : (await q.query(
      'update jobs set closed_at = now() where company_id = $1 and closed_at is null and not (external_id = any($2::text[])) returning id',
      [company!.id, listed])).rows.length
    await q.query(`update jobs j set canonical = r.rn = 1 from (select id, row_number() over (partition by lower(title), cities order by posted_at desc, id desc) as rn
      from jobs where company_id = $1 and closed_at is null) r where r.id = j.id and j.canonical <> (r.rn = 1)`, [company!.id])
    const added = changed.filter((r) => !known.has(r.external_id)).length
    return { added, updated: changed.length - added, closed }
  })
}

/** Notifies people about jobs first seen since their alert was last checked. */
export async function runAlerts(db: Db): Promise<number> {
  const { rows: alerts } = await db.query<{ id: number; oldest: string }>('select id, (min(checked_at) over ())::text as oldest from alerts where active')
  if (!alerts.length) return 0
  // Read once and shared by every alert. Each then narrows it to what it hasn't seen.
  // A newly added company brings months-old postings with it, and those aren't news.
  const recent = (await openJobs(db, alerts[0]!.oldest)).filter((j) => !isOld(j))
  let sent = 0
  for (const { id } of alerts) {
    // The row lock plus the moved watermark means overlapping runs can't notify twice.
    sent += await db.tx(async (q: Queryable) => {
      const { rows: [a] } = await q.query<{ user_id: string; name: string; filters: JobFilters; skills: string[]; fresh: number[] }>(
        `select a.user_id, a.name, a.filters, u.skills, array(select j.id from jobs j where j.first_seen > a.checked_at and j.closed_at is null and j.canonical) as fresh
         from alerts a join users u on u.id = a.user_id where a.id = $1 and a.active for update of a`, [id])
      if (!a) return 0
      const fresh = new Set(a.fresh)
      const jobs = recent.filter((j) => fresh.has(j.id)).filter(matcher(a.filters, closure(a.skills))).slice(0, 50)
      await q.query('update alerts set checked_at = now() where id = $1', [id])
      if (!jobs.length) return 0
      const title = `${jobs.length === 50 ? '50 or more' : jobs.length} new ${jobs.length === 1 ? 'job matches' : 'jobs match'} “${a.name}”`
      await q.query('insert into notifications (user_id, alert_id, title, job_ids) values ($1, $2, $3, $4::int[])', [a.user_id, id, title, jobs.map((j) => j.id)])
      return 1
    })
  }
  return sent
}

export async function ingest(db: Db, { boards = BOARDS, fetcher = fetchJson, log = (_: SourceResult) => {}, lane = newLane() } = {}) {
  const { rows: [run] } = await db.query<{ id: number }>('insert into ingest_runs default values returning id')
  const results: SourceResult[] = []
  const queue = [...boards]
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let board = queue.shift(); board; board = queue.shift()) {
      const r: SourceResult = { company: board.name, ok: false, fetched: 0, kept: 0, added: 0, updated: 0, closed: 0 }
      try {
        const held = await db.query<{ external_id: string }>('select j.external_id from jobs j join companies c on c.id = j.company_id where c.slug = $1 and j.content_hash like $2', [board.slug, `v${EXTRACTOR_VERSION}:%`])
        const { rows: [past] } = await db.query<{ skipped: string[] }>("select array(select jsonb_array_elements_text(skipped -> $2)) as skipped from companies where slug = $1", [board.slug, `v${EXTRACTOR_VERSION}`])
        const skipped = new Set(past?.skipped)
        const { fetched, jobs: raw, unchanged: listed } = await fetchBoard(board, fetcher, new Set([...held.rows.map((h) => h.external_id), ...skipped]), lane)
        const rows = [...new Map(raw.map((j) => normalise(j, board.name)).filter((j) => j !== null && (!board.early || isEarly(j))).map((j) => [j!.external_id, j!])).values()]
        const kept = new Set(rows.map((j) => j.external_id)), unchanged = listed.filter((id) => !skipped.has(id))
        // Remember what was read and turned down while it stays listed, so it isn't downloaded again every day.
        const passed = [...listed.filter((id) => skipped.has(id)), ...raw.map((j) => j.externalId).filter((id) => !kept.has(id))]
        Object.assign(r, await storeBoard(db, board, rows, fetched, unchanged), { ok: true, fetched, kept: rows.length + unchanged.length })
        if (readsOneByOne(board)) await db.query('update companies set skipped = $2::jsonb where slug = $1', [board.slug, JSON.stringify({ [`v${EXTRACTOR_VERSION}`]: passed })])
      } catch (e) { r.error = (e as Error).message.slice(0, 200) }
      results.push(r); log(r)
    }
  }))
  const notified = await runAlerts(db)
  // Housekeeping: expired sessions, abandoned guests and old rate-limit rows would otherwise pile up.
  await db.query('delete from sessions where expires_at < now()')
  await db.query("delete from users u where email is null and created_at < now() - interval '1 day' and not exists (select 1 from sessions s where s.user_id = u.id)")
  await db.query('delete from rate_limits where resets_at < now()')
  const sum = (k: 'added' | 'updated' | 'closed') => results.reduce((n, r) => n + r[k], 0)
  const totals = { added: sum('added'), updated: sum('updated'), closed: sum('closed') }
  await db.query('update ingest_runs set finished_at = now(), sources = $2::jsonb, added = $3, updated = $4, closed = $5 where id = $1', [run!.id, JSON.stringify(results), totals.added, totals.updated, totals.closed])
  return { ...totals, notified, results, failed: results.filter((r) => !r.ok) }
}
