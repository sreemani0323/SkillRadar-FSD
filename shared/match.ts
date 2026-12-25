import { closure, SKILL_BY_SLUG, SKILLS, type Skill } from './taxonomy'
import type { JobSkill } from './extract'

/** A nice-to-have counts for about a third of a must-have. */
export const PREFERRED_WEIGHT = 0.35
/** At or above this score we call someone a strong match. */
export const TARGET = 0.6

/** A posting that names fewer requirements than this says too little to be scored. */
export const MIN_UNITS = 3
export const judgeable = (skills: JobSkill[]) => units(skills).length >= MIN_UNITS

export interface Unit { weight: number; options: string[] }

/** Collapses a job's rows into scoring units: either/or groups count once. */
export function units(skills: JobSkill[]): Unit[] {
  const out: Unit[] = []
  const groups = new Map<number, Unit>()
  for (const k of skills) {
    const weight = k.required ? 1 : PREFERRED_WEIGHT
    if (k.grp === null) { out.push({ weight, options: [k.slug] }); continue }
    const g = groups.get(k.grp)
    if (g) { g.options.push(k.slug); g.weight = Math.max(g.weight, weight) } else {
      const unit = { weight, options: [k.slug] }
      groups.set(k.grp, unit); out.push(unit)
    }
  }
  return out
}

/** Share of a job's weighted requirements that `known` covers, 0..1. Null when the posting names no skills. */
export function score(jobUnits: Unit[], known: ReadonlySet<string>): number | null {
  let have = 0, total = 0
  for (const u of jobUnits) {
    total += u.weight
    if (u.options.some((o) => known.has(o))) have += u.weight
  }
  return total ? have / total : null
}

export interface Explained { score: number | null; have: string[][]; missing: string[][]; missingPreferred: string[][] }
export function explain(skills: JobSkill[], mine: Iterable<string>): Explained {
  const known = closure(mine)
  const us = units(skills)
  const gaps = us.filter((u) => !u.options.some((o) => known.has(o)))
  return {
    score: score(us, known),
    have: us.filter((u) => u.options.some((o) => known.has(o))).map((u) => u.options.filter((o) => known.has(o))),
    missing: gaps.filter((u) => u.weight === 1).map((u) => u.options),
    missingPreferred: gaps.filter((u) => u.weight < 1).map((u) => u.options),
  }
}

export const isStrong = (s: number | null) => s !== null && s >= TARGET - 1e-9

/** The single skill that would make this job a strong match, quickest to learn first. Null if it takes more than one. */
export function oneSkillAway(jobUnits: Unit[], known: ReadonlySet<string>): string | null {
  // Runs for every job on every tap, so it adds up what each missing skill is worth rather than rescoring the job.
  let have = 0, total = 0
  const worth = new Map<string, number>()
  for (const u of jobUnits) {
    total += u.weight
    if (u.options.some((o) => known.has(o))) have += u.weight
    else for (const o of u.options) worth.set(o, (worth.get(o) ?? 0) + u.weight)
  }
  let best: string | null = null
  for (const [slug, weight] of worth) if (isStrong((have + weight) / total) && (!best || SKILL_BY_SLUG.get(slug)!.effort < SKILL_BY_SLUG.get(best)!.effort)) best = slug
  return best
}

export interface PlanStep { slug: string; effort: Skill['effort']; strongMatches: number; gained: number; mentions: number; /** Prerequisites not yet covered at this point. */ buildsOn: string[] }
export interface Plan { jobs: number; strongNow: number; steps: PlanStep[] }

/** Mean of min(score, TARGET) / TARGET. This is what the planner maximises. */
export function objective(jobs: Unit[][], known: ReadonlySet<string>): number {
  let sum = 0
  for (const j of jobs) sum += Math.min(score(j, known) ?? 0, TARGET) / TARGET
  return jobs.length ? sum / jobs.length : 0
}

/**
 * Picks the k skills that open up the most jobs, given what you already know.
 *
 * Counting "jobs over the threshold" directly is a poor thing to climb: most jobs need two or
 * more new skills, so every single step looks worthless. Instead we maximise capped coverage,
 * where each job contributes its score up to TARGET. Weighted coverage is monotone submodular and
 * capping it with a concave function keeps it so, which means plain greedy selection is
 * guaranteed to reach at least (1 - 1/e) ≈ 63% of the best possible gain (Nemhauser et al., 1978).
 * tests/match.test.ts checks that bound against brute force.
 *
 * A step is credited only for itself, never for what it implies. Otherwise "learn Helm" would
 * collect the value of Kubernetes and Docker as well, and always beat learning Docker first.
 *
 * Trying a skill only visits the jobs that ask for it, through an inverted index, so this runs in the
 * browser on every tap.
 */
export function plan(jobSkills: JobSkill[][], mine: Iterable<string>, k = 5): Plan {
  const known = closure(mine)
  const jobs = jobSkills.map(units).filter((u) => u.length > 0).map((us) => {
    const total = us.reduce((n, u) => n + u.weight, 0)
    return { us, total, have: us.reduce((n, u) => n + (u.options.some((o) => known.has(o)) ? u.weight : 0), 0) }
  })
  type Entry = { job: (typeof jobs)[number]; unit: Unit }
  const index = new Map<string, Entry[]>(), mentions = new Map<string, number>()
  for (const job of jobs) {
    for (const unit of job.us) for (const o of unit.options) { const list = index.get(o); if (list) list.push({ job, unit }); else index.set(o, [{ job, unit }]) }
    for (const slug of new Set(job.us.flatMap((u) => u.options))) mentions.set(slug, (mentions.get(slug) ?? 0) + 1)
  }
  /** What learning one skill adds, in capped coverage and in jobs that become strong. */
  const gain = (slug: string) => {
    let value = 0, strong = 0
    const seen = new Map<Entry['job'], number>()
    for (const { job, unit } of index.get(slug) ?? []) if (!unit.options.some((o) => known.has(o))) seen.set(job, (seen.get(job) ?? 0) + unit.weight)
    for (const [job, extra] of seen) {
      const before = job.have / job.total, after = (job.have + extra) / job.total
      value += (Math.min(after, TARGET) - Math.min(before, TARGET)) / TARGET
      if (isStrong(after) && !isStrong(before)) strong++
    }
    return { value, strong }
  }
  const learn = (slug: string, sign: 1 | -1 = 1) => {
    if (sign === -1) known.delete(slug)
    for (const { job, unit } of index.get(slug) ?? []) if (!unit.options.some((o) => known.has(o))) job.have += sign * unit.weight
    if (sign === 1) known.add(slug)
  }

  const chosen: Skill[] = []
  while (chosen.length < k) {
    let best: { skill: Skill; value: number } | null = null
    for (const skill of SKILLS) {
      if (known.has(skill.slug) || !index.has(skill.slug)) continue
      const { value } = gain(skill.slug)
      if (value > (best?.value ?? 0) + 1e-9) best = { skill, value }
    }
    if (!best) break
    learn(best.skill.slug)
    chosen.push(best.skill)
  }
  for (const s of [...chosen].reverse()) learn(s.slug, -1)

  // The set is what was optimised, so the order is free. Whatever pays back soonest for the effort goes first,
  // counting both new strong fits and progress towards others. Strong fits alone are too few to rank by: one
  // job either way would decide it. A prerequisite always comes before what builds on it.
  const strongNow = jobs.filter((j) => isStrong(j.have / j.total)).length
  const left = new Set(chosen), steps: PlanStep[] = []
  let strongMatches = strongNow
  while (left.size) {
    const ready = [...left].filter((s) => { const needs = closure([s.slug]); return ![...left].some((o) => o !== s && needs.has(o.slug)) })
    const next = ready.map((s) => ({ s, g: gain(s.slug) })).sort((a, b) => (b.g.strong + b.g.value) / b.s.effort - (a.g.strong + a.g.value) / a.s.effort)[0]!
    left.delete(next.s)
    const buildsOn = next.s.implies.filter((i) => !known.has(i))
    learn(next.s.slug)
    strongMatches += next.g.strong
    steps.push({ slug: next.s.slug, effort: next.s.effort, strongMatches, gained: next.g.strong, mentions: mentions.get(next.s.slug)!, buildsOn })
  }
  return { jobs: jobs.length, strongNow, steps }
}
