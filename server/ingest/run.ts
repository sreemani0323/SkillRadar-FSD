import { createHash } from 'node:crypto'
import type { Db, Queryable } from '../db'
import { classifyFamily, classifyLevel, extractJobSkills, extractYears, findSkills, isVagueTitle, parseLocation } from '../../shared/extract'
import { skillName } from '../../shared/taxonomy'
import { BOARDS, fetchBoard, fetchJson, type Board, type Fetcher, type RawJob } from './sources'
import { filterSql, type JobFilters } from '../filters'

/** Bump when extraction rules change, so unchanged postings are read again. */
const EXTRACTOR_VERSION = 2

export interface SourceResult { company: string; ok: boolean; fetched: number; kept: number; added: number; updated: number; closed: number; error?: string }

/** Turns a raw posting into a row, or null if it isn't a tech job in India. */
export function normalise(raw: RawJob, company: string) {
  const family = classifyFamily(raw.title)
  const place = parseLocation(raw.location)
  if (!family || !place.india) return null
  const skills = extractJobSkills(raw.text, company)
  // "Engineer" alone also means brakes and chip layout, so a vague title needs proof in the text.
  if (skills.length < (isVagueTitle(raw.title) ? 3 : 1)) return null
  const years = extractYears(raw.text)
  const remote = raw.remote || place.remote
  return {
    external_id: raw.externalId, title: raw.title, family, level: classifyLevel(raw.title, years?.min ?? null, raw.entry),
    min_years: years?.min ?? null, max_years: years?.max ?? null,
    location: place.cities.length ? place.cities.join(', ') : remote ? 'Remote, India' : 'India',
    cities: place.cities, remote, url: raw.url, description: raw.text, posted_at: raw.postedAt,
    skills, skill_text: skills.map((k) => skillName(k.slug)).join(' '),
    content_hash: `v${EXTRACTOR_VERSION}:${createHash('sha256').update(JSON.stringify(raw)).digest('hex')}`,
  }
}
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
        insert into jobs (company_id, external_id, title, family, level, min_years, max_years, location, cities, remote, url, description, posted_at, content_hash, search)
        select $1, r.external_id, r.title, r.family, r.level, r.min_years, r.max_years, r.location,
               array(select jsonb_array_elements_text(r.cities)), r.remote, r.url, r.description, r.posted_at, r.content_hash,
               setweight(to_tsvector('english', r.title || ' ' || $3), 'A') || setweight(to_tsvector('english', r.skill_text), 'B') || setweight(to_tsvector('english', left(r.description, 20000)), 'D')
        from jsonb_to_recordset($2::jsonb) as r(external_id text, title text, family text, level text, min_years int, max_years int, location text,
             cities jsonb, remote boolean, url text, description text, posted_at timestamptz, content_hash text, skill_text text)
        on conflict (company_id, external_id) do update set
          title = excluded.title, family = excluded.family, level = excluded.level, min_years = excluded.min_years, max_years = excluded.max_years,
          location = excluded.location, cities = excluded.cities, remote = excluded.remote, url = excluded.url, description = excluded.description,
          posted_at = excluded.posted_at, content_hash = excluded.content_hash, search = excluded.search
        returning id, external_id`, [company!.id, JSON.stringify(changed), board.name])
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
  const { rows: alerts } = await db.query<{ id: number }>('select id from alerts where active')
  let sent = 0
  for (const { id } of alerts) {
    // The row lock plus the moved watermark means overlapping runs can't notify twice.
    sent += await db.tx(async (q: Queryable) => {
      const { rows: [a] } = await q.query<{ user_id: string; name: string; filters: JobFilters; checked_at: Date; now: Date }>(
        'select user_id, name, filters, checked_at, now() as now from alerts where id = $1 and active for update', [id])
      if (!a) return 0
      const { where, params } = filterSql(a.filters)
      const { rows: jobs } = await q.query<{ id: number }>(
        `select j.id from jobs j join companies c on c.id = j.company_id where ${where} and j.first_seen > $${params.length + 1} order by j.posted_at desc limit 50`, [...params, a.checked_at])
      await q.query('update alerts set checked_at = now() where id = $1', [id])
      if (!jobs.length) return 0
      const title = `${jobs.length === 50 ? '50 or more' : jobs.length} new ${jobs.length === 1 ? 'job matches' : 'jobs match'} “${a.name}”`
      await q.query('insert into notifications (user_id, alert_id, title, job_ids) values ($1, $2, $3, $4::int[])', [a.user_id, id, title, jobs.map((j) => j.id)])
      return 1
    })
  }
  return sent
}

/** Hacker News stories that mention a skill in the taxonomy. */
async function ingestNews(db: Db, fetcher: Fetcher) {
  const since = Math.floor(Date.now() / 1000) - 14 * 86_400
  const body = await fetcher(`https://hn.algolia.com/api/v1/search?tags=story&numericFilters=points>80,created_at_i>${since}&hitsPerPage=500`) as { hits: any[] }
  const rows = body.hits.filter((h) => /^https?:\/\//.test(h.url ?? '')).map((h) => ({ id: h.objectID, title: h.title, url: h.url, points: h.points, comments: h.num_comments ?? 0, posted_at: h.created_at, skills: findSkills(h.title) })).filter((h) => h.skills.length)
  await db.query(`insert into news (id, title, url, points, comments, posted_at, skills)
    select id, title, url, points, comments, posted_at, array(select jsonb_array_elements_text(skills))
    from jsonb_to_recordset($1::jsonb) as r(id text, title text, url text, points int, comments int, posted_at timestamptz, skills jsonb)
    on conflict (id) do update set points = excluded.points, comments = excluded.comments`, [JSON.stringify(rows)])
  await db.query("delete from news where posted_at < now() - interval '30 days'")
}

export async function ingest(db: Db, { boards = BOARDS, fetcher = fetchJson, log = (_: SourceResult) => {} } = {}) {
  const { rows: [run] } = await db.query<{ id: number }>('insert into ingest_runs default values returning id')
  const results: SourceResult[] = []
  const queue = [...boards]
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let board = queue.shift(); board; board = queue.shift()) {
      const r: SourceResult = { company: board.name, ok: false, fetched: 0, kept: 0, added: 0, updated: 0, closed: 0 }
      try {
        const held = await db.query<{ external_id: string }>('select j.external_id from jobs j join companies c on c.id = j.company_id where c.slug = $1 and j.content_hash like $2', [board.slug, `v${EXTRACTOR_VERSION}:%`])
        const { fetched, jobs: raw, unchanged } = await fetchBoard(board, fetcher, new Set(held.rows.map((h) => h.external_id)))
        const rows = [...new Map(raw.map((j) => normalise(j, board.name)).filter((j) => j !== null).map((j) => [j.external_id, j])).values()]
        Object.assign(r, await storeBoard(db, board, rows, fetched, unchanged), { ok: true, fetched, kept: rows.length + unchanged.length })
      } catch (e) { r.error = (e as Error).message.slice(0, 200) }
      results.push(r); log(r)
    }
  }))
  let newsError: string | undefined
  try { await ingestNews(db, fetcher) } catch (e) { newsError = (e as Error).message }
  const notified = await runAlerts(db)
  // Housekeeping: expired sessions, abandoned guests and old rate-limit rows would otherwise pile up.
  await db.query('delete from sessions where expires_at < now()')
  await db.query("delete from users u where email is null and created_at < now() - interval '1 day' and not exists (select 1 from sessions s where s.user_id = u.id)")
  await db.query('delete from rate_limits where resets_at < now()')
  const sum = (k: 'added' | 'updated' | 'closed') => results.reduce((n, r) => n + r[k], 0)
  const totals = { added: sum('added'), updated: sum('updated'), closed: sum('closed') }
  await db.query('update ingest_runs set finished_at = now(), sources = $2::jsonb, added = $3, updated = $4, closed = $5 where id = $1', [run!.id, JSON.stringify(results), totals.added, totals.updated, totals.closed])
  return { ...totals, notified, newsError, results, failed: results.filter((r) => !r.ok) }
}
