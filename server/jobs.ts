import type { Db } from './db'
import type { JobSkill } from '../shared/extract'
import { judgeable, score, units } from '../shared/match'
import { closure } from '../shared/taxonomy'
import { filterSql, type JobFilters } from './filters'

export const JOB_COLUMNS = `j.id, j.title, j.family, j.level, j.min_years as "minYears", j.max_years as "maxYears", j.location, j.remote, j.url,
  j.posted_at as "postedAt", j.closed_at as "closedAt", c.name as company, c.slug as "companySlug"`
export const PAGE_SIZE = 20

const SKILLS_JSON = `(select coalesce(json_agg(json_build_object('slug', s.skill, 'required', s.required, 'grp', s.grp) order by s.required desc, s.skill), '[]'::json) from job_skills s where s.job_id = j.id) as skills`

export type ScoredRow = { id: number; skills: JobSkill[] }

/** Matching jobs with their skills only: small enough to score every one of them in memory. */
export async function skillRows(db: Db, filters: JobFilters): Promise<ScoredRow[]> {
  const { where, params } = filterSql(filters)
  return (await db.query<ScoredRow>(`select j.id, ${SKILLS_JSON} from jobs j join companies c on c.id = j.company_id where ${where} order by j.posted_at desc, j.id desc`, params)).rows
}

export async function searchJobs(db: Db, filters: JobFilters, opts: { sort: 'match' | 'new'; page: number; mine: string[] }) {
  const offset = (opts.page - 1) * PAGE_SIZE
  const known = closure(opts.mine)
  const withScore = (r: ScoredRow) => ({ ...r, score: opts.mine.length && judgeable(r.skills) ? score(units(r.skills), known) : null })
  let page: ReturnType<typeof withScore>[], total: number

  if (opts.sort === 'match' && opts.mine.length) {
    // The score has one implementation, in shared/match.ts, rather than a second one in SQL that
    // could drift from it. Scoring a couple of thousand rows here takes single-digit milliseconds.
    const all = (await skillRows(db, filters)).map(withScore).sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
    total = all.length
    page = all.slice(offset, offset + PAGE_SIZE)
  } else {
    const { where, params } = filterSql(filters)
    const from = `from jobs j join companies c on c.id = j.company_id where ${where}`
    const [count, rows] = await Promise.all([
      db.query<{ n: number }>(`select count(*)::int as n ${from}`, params),
      db.query<ScoredRow>(`select j.id, ${SKILLS_JSON} ${from} order by j.posted_at desc, j.id desc limit ${PAGE_SIZE} offset ${offset}`, params),
    ])
    total = count.rows[0]!.n
    page = rows.rows.map(withScore)
  }
  const { rows } = await db.query(`select ${JOB_COLUMNS} from jobs j join companies c on c.id = j.company_id where j.id = any($1::int[])`, [page.map((r) => r.id)])
  const byId = new Map(rows.map((r) => [r.id, r]))
  return { total, page: opts.page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), jobs: page.map((r) => ({ ...byId.get(r.id), skills: r.skills, score: r.score })) }
}

/** Every open job with just enough to score and list it, so the browser can answer each tap without a request. */
export async function jobPool(db: Db) {
  const { where, params } = filterSql({})
  const { rows } = await db.query<{ skills: JobSkill[] }>(`select j.id, j.title, j.family, j.level, j.min_years as "minYears", j.max_years as "maxYears", j.location, j.remote, j.posted_at as "postedAt", c.name as company, ${SKILLS_JSON}
    from jobs j join companies c on c.id = j.company_id where ${where} order by j.posted_at desc, j.id desc`, params)
  return rows.filter((r) => judgeable(r.skills)).map((r) => ({ ...r, skills: r.skills.map((k) => [k.slug, k.required ? 1 : 0, k.grp] as const) }))
}

export async function getJob(db: Db, id: number) {
  const { rows } = await db.query(`select ${JOB_COLUMNS}, j.description, ${SKILLS_JSON} from jobs j join companies c on c.id = j.company_id where j.id = $1`, [id])
  return rows[0] ?? null
}
