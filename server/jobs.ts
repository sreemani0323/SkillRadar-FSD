import type { Queryable } from './db'
import type { CatalogJob } from '../shared/filter'

const COLUMNS = `j.id, j.title, j.family, j.level, j.min_years as "minYears", j.max_years as "maxYears", j.location, j.remote,
  j.posted_at as "postedAt", c.name as company, c.slug as "companySlug"`

/** Open jobs in the shape the browser and the alerts both work on. `since` keeps only those first seen after a moment. */
export async function openJobs(q: Queryable, since?: Date | string): Promise<CatalogJob[]> {
  const { rows } = await q.query<CatalogJob>(`select ${COLUMNS}, j.cities, '[]'::json as also,
      (select coalesce(json_agg(json_build_array(s.skill, s.required::int, s.grp) order by s.required desc, s.skill), '[]'::json) from job_skills s where s.job_id = j.id) as skills
    from jobs j join companies c on c.id = j.company_id
    where j.closed_at is null and j.canonical${since ? ' and j.first_seen > $1' : ''} order by j.posted_at desc, j.id desc`, since ? [since] : [])
  return rows
}

/** One opening posted once per city becomes one job in several cities, led by its newest posting. */
export function mergeTwins(jobs: CatalogJob[]): CatalogJob[] {
  const seen = new Map<string, CatalogJob>()
  for (const j of jobs) {
    const key = JSON.stringify([j.companySlug, j.title.toLowerCase(), j.minYears, j.skills])
    const first = seen.get(key)
    if (!first) { seen.set(key, { ...j, cities: [...j.cities], also: [] }); continue }
    first.also.push({ id: j.id, location: j.location })
    first.cities = [...new Set([...first.cities, ...j.cities])]
    first.remote ||= j.remote
  }
  return [...seen.values()]
}

/** Everything a visitor without an account needs, in one document that changes once a day. */
export async function catalog(q: Queryable) {
  const [jobs, run] = await Promise.all([openJobs(q), lastRun(q)])
  return { jobs: mergeTwins(jobs), lastRun: run }
}

export async function lastRun(q: Queryable) {
  const { rows } = await q.query<{ finishedAt: Date; added: number; closed: number; ok: number; boards: number }>(`select finished_at as "finishedAt", added, closed,
    (select count(*)::int from jsonb_array_elements(sources) s where (s->>'ok')::boolean) as ok, jsonb_array_length(sources) as boards
    from ingest_runs where finished_at is not null order by id desc limit 1`)
  return rows[0] ?? null
}

export async function getJob(q: Queryable, id: number) {
  const { rows } = await q.query(`select ${COLUMNS}, j.url, j.closed_at as "closedAt", j.description,
      (select coalesce(json_agg(json_build_object('slug', s.skill, 'required', s.required, 'grp', s.grp) order by s.required desc, s.skill), '[]'::json) from job_skills s where s.job_id = j.id) as skills
    from jobs j join companies c on c.id = j.company_id where j.id = $1`, [id])
  return rows[0] ?? null
}
