import { describe, expect, it } from 'vitest'
import type { JobSkill } from '../shared/extract'
import { explain, judgeable, objective, oneSkillAway, plan, score, units } from '../shared/match'
import { closure, SKILL_BY_SLUG, SKILLS } from '../shared/taxonomy'

const need = (...slugs: string[]): JobSkill[] => slugs.map((slug) => ({ slug, required: true, grp: null }))

describe('taxonomy', () => {
  it('has unique slugs and only implies skills that exist', () => {
    expect(SKILL_BY_SLUG.size).toBe(SKILLS.length)
    for (const s of SKILLS) for (const i of s.implies) expect(SKILL_BY_SLUG.has(i), `${s.slug} implies ${i}`).toBe(true)
  })
  it('follows implications transitively', () => expect([...closure(['nextjs'])].sort()).toEqual(['javascript', 'nextjs', 'react']))
})

describe('score', () => {
  it('weighs must-haves above nice-to-haves', () => {
    const job = units([...need('python'), { slug: 'docker', required: false, grp: null }])
    expect(score(job, new Set(['python']))).toBeCloseTo(1 / 1.35)
    expect(score(job, new Set(['docker']))).toBeCloseTo(0.35 / 1.35)
  })
  it('lets any member satisfy an either/or group', () => {
    const job = units([{ slug: 'java', required: true, grp: 1 }, { slug: 'go', required: true, grp: 1 }, ...need('sql')])
    expect(score(job, new Set(['go']))).toBe(0.5)
    expect(score(job, new Set(['go', 'java']))).toBe(0.5)
  })
  it('has no opinion on a posting without skills', () => expect(score(units([]), new Set(['go']))).toBeNull())
  it('declines to judge vague postings', () => { expect(judgeable(need('sql', 'git'))).toBe(false); expect(judgeable(need('sql', 'git', 'aws'))).toBe(true) })
  it('explains itself', () => {
    const e = explain([...need('javascript', 'sql'), { slug: 'aws', required: false, grp: null }], ['react'])
    expect(e).toMatchObject({ have: [['javascript']], missing: [['sql']], missingPreferred: [['aws']] })
  })
})

describe('oneSkillAway', () => {
  const job = units(need('java', 'sql', 'spring', 'aws', 'git'))
  it('names a skill that is enough on its own', () => {
    const missing = oneSkillAway(job, new Set(['java', 'sql']))!
    expect(score(job, new Set(['java', 'sql', missing]))).toBeGreaterThanOrEqual(0.6)
  })
  it('stays quiet when it takes more than one, or none', () => {
    expect(oneSkillAway(job, new Set(['java']))).toBeNull()
    expect(oneSkillAway(units(need('java')), new Set(['java']))).toBeNull()
  })
})

describe('plan', () => {
  it('finds a route even when no single skill unlocks anything', () => {
    const p = plan([need('java', 'spring', 'kafka', 'redis'), need('java', 'spring', 'mysql', 'docker')], [], 3)
    expect(p.strongNow).toBe(0)
    expect(p.steps.map((s) => s.slug)).toEqual(expect.arrayContaining(['java', 'spring']))
    expect(p.steps.at(-1)!.strongMatches).toBeGreaterThan(0)
  })
  it('teaches prerequisites first, and names the ones it leaves out', () => {
    const both = plan([need('helm'), need('helm', 'aws'), need('kubernetes'), need('docker')], [], 4).steps
    expect(both.map((s) => s.slug)).toEqual(['docker', 'kubernetes', 'helm', 'aws'])
    expect(plan([need('kubernetes')], []).steps[0]).toMatchObject({ slug: 'kubernetes', buildsOn: ['docker'] })
  })
  it('puts what pays back soonest first', () => {
    // REST takes days and finishes two jobs; Java takes months and finishes one.
    const { steps } = plan([need('sql', 'git', 'rest'), need('sql', 'git', 'rest', 'css'), need('java', 'sql')], ['sql'], 3)
    expect(steps[0]!.effort).toBe(1)
    expect(steps.at(-1)!.slug).toBe('java')
  })
  it('counts strong matches the same way the score does', () => {
    const jobs = [need('java', 'sql', 'aws', 'git'), need('python', 'sql', 'docker'), need('kubernetes', 'aws', 'docker')]
    const p = plan(jobs, ['sql'], 5)
    const known = closure(['sql'])
    for (const s of p.steps) { known.add(s.slug); expect(s.strongMatches).toBe(jobs.filter((j) => score(units(j), known)! >= 0.6).length) }
  })
  it('stops when nothing more would help, and handles no jobs', () => {
    expect(plan([need('python')], ['python']).steps).toEqual([])
    expect(plan([], ['python'])).toEqual({ jobs: 0, strongNow: 0, steps: [] })
  })
  it('stays within (1 - 1/e) of the true optimum on 150 random markets', () => {
    // A seeded generator, so a failure can be reproduced.
    let seed = 42
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
    const pool = ['python', 'java', 'react', 'spring', 'docker', 'kubernetes', 'aws', 'sql', 'postgresql', 'kafka']
    let worst = 1
    for (let t = 0; t < 150; t++) {
      const jobs = Array.from({ length: 12 }, () => {
        const picked = pool.filter(() => rand() < 0.4)
        return picked.map((slug, i): JobSkill => ({ slug, required: rand() < 0.75, grp: picked.length > 3 && i < 2 ? 1 : null }))
      }).filter((j) => j.length)
      const us = jobs.map(units)
      const start = objective(us, new Set())
      const value = (slugs: string[]) => objective(us, new Set(slugs)) - start
      let best = 0
      for (let a = 0; a < pool.length; a++) for (let b = a + 1; b < pool.length; b++) for (let c = b + 1; c < pool.length; c++) best = Math.max(best, value([pool[a]!, pool[b]!, pool[c]!]))
      if (best > 0) worst = Math.min(worst, value(plan(jobs, [], 3).steps.map((s) => s.slug)) / best)
    }
    console.log(`greedy vs optimum, worst case: ${(worst * 100).toFixed(1)}%`)
    expect(worst).toBeGreaterThanOrEqual(1 - 1 / Math.E)
  })
})
