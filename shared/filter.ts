import { resolveSkill, type JobSkill } from './extract'
import { isStrong, judgeable, score, units } from './match'
import { FAMILIES, LEVELS, skillName, type Family, type Level } from './taxonomy'

/** One open job as published in the catalogue: enough to filter, score and list it. */
export interface CatalogJob {
  id: number; title: string; family: Family; level: Level | null; minYears: number | null; maxYears: number | null
  location: string; cities: string[]; remote: boolean; postedAt: string; company: string; companySlug: string
  /** [skill, 1 if a must-have, either/or group]. Kept terse because every visitor downloads all of them. */
  skills: [string, 0 | 1, number | null][]
  /** The same opening listed again for other places. */
  also: { id: number; location: string }[]
}
export const unpack = (skills: CatalogJob['skills']): JobSkill[] => skills.map(([slug, required, grp]) => ({ slug, required: required === 1, grp }))

export interface JobFilters {
  q?: string; family?: Family; level?: Level | 'early'; city?: string; company?: string; skill?: string; remote?: true
  /** Posted within this many days. */
  days?: number
  /** Only strong fits. Needs the person's skills. */
  fit?: true
}

/** "early" is what someone starting out can realistically apply to: up to 2 years, or nothing stated. */
const EARLY: (Level | null)[] = [null, 'intern', 'fresher', 'junior']
export const EARLY_LABEL = 'Up to 2 years, or not stated'

/** Whether someone starting out could apply. A senior title counts even when no years are given. */
export const inReach = (j: Pick<CatalogJob, 'level' | 'minYears'>) => EARLY.includes(j.level) && (j.minYears ?? 0) <= 2

/** Boards leave old postings up, and applying to one that was filled long ago is a wasted evening. */
export const OLD_DAYS = 90
export const isOld = (j: Pick<CatalogJob, 'postedAt'>) => Date.parse(j.postedAt) < Date.now() - OLD_DAYS * 86_400_000

const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}+#.]+/u).filter(Boolean)

/**
 * Builds the test for one set of filters. The jobs page and the alerts that run after each import share it,
 * so an alert can never disagree with the search it was made from.
 */
export function matcher(f: JobFilters, known: ReadonlySet<string> = new Set()) {
  const typed = f.q ? resolveSkill(f.q) : undefined // "k8s" finds Kubernetes jobs
  const wanted = f.q ? words(f.q) : []
  const since = f.days ? Date.now() - f.days * 86_400_000 : 0
  return (j: CatalogJob): boolean => {
    if (f.family && j.family !== f.family) return false
    if (f.level === 'early' ? !EARLY.includes(j.level) : f.level && j.level !== f.level) return false
    if (f.city && !j.cities.includes(f.city)) return false
    if (f.company && j.companySlug !== f.company) return false
    if (f.remote && !j.remote) return false
    if (f.skill && !j.skills.some(([s]) => s === f.skill)) return false
    if (since && Date.parse(j.postedAt) < since) return false
    if (f.q && !wanted.length) return false // only punctuation
    if (wanted.length && !j.skills.some(([s]) => s === typed)) {
      const text = words(`${j.title} ${j.company} ${j.location} ${j.skills.map(([s]) => skillName(s)).join(' ')}`)
      // The start of a word is enough while typing, unless it already names a skill: "java" isn't JavaScript.
      if (!wanted.every((w) => text.some((t) => typed ? t === w : t.startsWith(w)))) return false
    }
    if (f.fit) { const skills = unpack(j.skills); if (!judgeable(skills) || !isStrong(score(units(skills), known))) return false }
    return true
  }
}

/** Filters in words, used to name an alert. */
export const describe = (f: JobFilters, companyName = f.company) => {
  const what = [f.fit && 'strong fits', f.q && `“${f.q}”`, f.family && FAMILIES[f.family], f.skill && skillName(f.skill)].filter(Boolean).join(', ') || 'jobs'
  const limits = [f.level && (f.level === 'early' ? 'up to 2 years' : LEVELS[f.level].toLowerCase()), companyName && `at ${companyName}`, f.city && `in ${f.city}`, f.remote && 'remote'].filter(Boolean).join(', ')
  const text = `new ${what}${limits && `, ${limits}`}`.replace('new “', 'New “')
  return (text[0]!.toUpperCase() + text.slice(1)).slice(0, 80)
}
