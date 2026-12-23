import { useQuery } from '@tanstack/react-query'
import type { JobSkill } from '../../shared/extract'
import { isStrong, oneSkillAway, score, units, type Unit } from '../../shared/match'
import type { Family, Level } from '../../shared/taxonomy'
import { api, type Job } from './api'

type PoolRow = Omit<Job, 'skills' | 'score' | 'url' | 'closedAt' | 'companySlug'> & { skills: [string, 0 | 1, number | null][] }
export type PoolJob = Omit<PoolRow, 'skills'> & { skills: JobSkill[]; units: Unit[] }
export interface Fit { job: PoolJob; score: number; strong: boolean; away: string | null }

/** Every open job, scored here rather than on the server, so a tap is answered at once. */
export const usePool = () => useQuery({
  queryKey: ['pool'], staleTime: 600_000,
  queryFn: async () => (await api<{ jobs: PoolRow[] }>('/pool')).jobs.map((j): PoolJob => {
    const skills = j.skills.map(([slug, required, grp]) => ({ slug, required: required === 1, grp }))
    return { ...j, skills, units: units(skills) }
  }),
})

const EARLY: (Level | null)[] = [null, 'intern', 'fresher', 'junior']
export const inScope = (pool: PoolJob[], family: Family | '', early: boolean) => pool.filter((j) => (!family || j.family === family) && (!early || EARLY.includes(j.level)))

export function fitAll(jobs: PoolJob[], known: ReadonlySet<string>): Fit[] {
  return jobs.map((job) => {
    const s = score(job.units, known) ?? 0
    const strong = isStrong(s)
    return { job, score: s, strong, away: strong || !known.size ? null : oneSkillAway(job.units, known) }
  })
}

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
