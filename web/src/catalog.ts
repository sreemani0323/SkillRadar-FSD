import { useQuery } from '@tanstack/react-query'
import { inReach, isOld, unpack, type CatalogJob } from '../../shared/filter'
import { isStrong, MIN_UNITS, oneSkillAway, score, units, type Unit } from '../../shared/match'
import { api } from './api'

export type OpenJob = CatalogJob & { units: Unit[]; judged: boolean }
/** `score` is null when the posting names too few skills to judge. */
export interface Fit { job: OpenJob; score: number | null; strong: boolean; away: string | null }
interface Run { finishedAt: string; ok: number; boards: number }

const count = <T,>(items: T[], keys: (t: T) => string[]) => {
  const n = new Map<string, number>()
  for (const i of items) for (const k of keys(i)) n.set(k, (n.get(k) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

/** Every open job, fetched once. Searching, scoring and planning all happen here, so none of them waits on a server. */
export const useCatalog = () => useQuery({
  queryKey: ['catalog'], staleTime: 600_000, gcTime: Infinity,
  queryFn: async () => {
    const { jobs: raw, lastRun } = await api<{ jobs: CatalogJob[]; lastRun: Run | null }>('/catalog')
    const jobs = raw.map((j): OpenJob => { const u = units(unpack(j.skills)); return { ...j, units: u, judged: u.length >= MIN_UNITS } })
    const names = new Map(jobs.map((j) => [j.companySlug, j.company]))
    return {
      jobs, lastRun, byId: new Map(jobs.map((j) => [j.id, j])),
      cities: count(jobs, (j) => j.cities), families: count(jobs, (j) => [j.family]),
      companies: count(jobs, (j) => [j.companySlug]).map(([slug, n]) => ({ slug, name: names.get(slug)!, jobs: n })).sort((a, b) => a.name.localeCompare(b.name)),
    }
  },
})

export const fitOf = (job: OpenJob, known: ReadonlySet<string>): Fit => {
  const s = job.judged ? score(job.units, known) ?? 0 : null
  const strong = isStrong(s)
  return { job, score: s, strong, away: s === null || strong || !known.size ? null : oneSkillAway(job.units, known) }
}
/**
 * Best fit first. Fits within a tenth of each other are as good as equal, so the newer posting leads. Asking for
 * more experience than a beginner has costs about as much as missing a third of the skills. Having been up for months
 * costs more: just enough to put every recent strong fit a beginner can apply to above every old one.
 */
const rank = (f: Fit) => f.score === null ? -9 : Math.round((f.score - (inReach(f.job) ? 0 : 0.35) - (isOld(f.job) ? 0.45 : 0)) * 10)
export const byFit = (a: Fit, b: Fit) => rank(b) - rank(a) || b.job.postedAt.localeCompare(a.job.postedAt)

const LAST = 'lastVisit'
/** When this person was last here, if that was a different sitting. Read once per page load. */
export const lastVisit: Date | null = (() => {
  try {
    const [previous, current] = (localStorage.getItem(LAST) ?? '').split(',').map(Number)
    const now = Date.now()
    // A visit lasts until eight hours pass without one; reloading doesn't reset what counts as new.
    const before = !current ? 0 : now - current > 8 * 3_600_000 ? current : previous || 0
    localStorage.setItem(LAST, `${before},${now}`)
    return before ? new Date(before) : null
  } catch { return null }
})()
