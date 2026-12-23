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
  const gaps = jobUnits.filter((u) => !u.options.some((o) => known.has(o))).flatMap((u) => u.options)
  return gaps.filter((g) => isStrong(score(jobUnits, new Set(known).add(g)))).sort((a, b) => SKILL_BY_SLUG.get(a)!.effort - SKILL_BY_SLUG.get(b)!.effort)[0] ?? null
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
 */
export function plan(jobSkills: JobSkill[][], mine: Iterable<string>, k = 5): Plan {
  const jobs = jobSkills.map(units).filter((u) => u.length > 0)
  const start = closure(mine)
  const strong = (known: ReadonlySet<string>) => jobs.reduce((n, j) => n + ((score(j, known) ?? 0) >= TARGET - 1e-9 ? 1 : 0), 0)
  const mentions = new Map<string, number>()
  for (const j of jobs) for (const slug of new Set(j.flatMap((u) => u.options))) mentions.set(slug, (mentions.get(slug) ?? 0) + 1)

  const chosen: Skill[] = []
  const known = new Set(start)
  let current = objective(jobs, known)
  while (chosen.length < k) {
    let best: { skill: Skill; value: number } | null = null
    for (const skill of SKILLS) {
      if (known.has(skill.slug) || !mentions.has(skill.slug)) continue
      const value = objective(jobs, new Set(known).add(skill.slug))
      if (!best || value > best.value + 1e-12) best = { skill, value }
    }
    if (!best || best.value <= current + 1e-12) break
    known.add(best.skill.slug)
    chosen.push(best.skill)
    current = best.value
  }

  // The set is what was optimised, so it can be reordered freely: prerequisites go first.
  const ordered: Skill[] = []
  const place = (s: Skill) => {
    if (ordered.includes(s)) return
    const needs = closure([s.slug])
    for (const other of chosen) if (other !== s && needs.has(other.slug)) place(other)
    ordered.push(s)
  }
  chosen.forEach(place)

  const sofar = new Set(start)
  const strongNow = strong(sofar)
  let before = strongNow
  const steps = ordered.map((s): PlanStep => {
    const buildsOn = s.implies.filter((i) => !sofar.has(i))
    sofar.add(s.slug)
    const now = strong(sofar)
    const gained = now - before
    before = now
    return { slug: s.slug, effort: s.effort, strongMatches: now, gained, mentions: mentions.get(s.slug)!, buildsOn }
  })
  return { jobs: jobs.length, strongNow, steps }
}
