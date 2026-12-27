import { existsSync, readFileSync } from 'node:fs'
import { classifyLevel, extractJobSkills, extractYears } from '../shared/extract'
import { isStrong, MIN_UNITS, score, units } from '../shared/match'
import { closure, SKILL_BY_SLUG } from '../shared/taxonomy'

export const TEXTS = '.data/accuracy.json' // The postings belong to their employers, so their text isn't in the repository.
export interface Posting { title: string; company: string; description: string }
export interface Label { half: string; key: string; title: string; must: string[][]; nice: string[][]; unclear: Set<string>; years: number | null; level: string }

const groups = (text: string) => (text.match(/\[[^\]]+\]|\S+/g) ?? []).map((g) => g.replace(/[[\]]/g, '').split('/'))

export function labels(): Label[] {
  return readFileSync('accuracy/labels.txt', 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((line) => {
    const [half, key, title, must, nice, unclear, years, level] = line.split('|').map((p) => p.trim()) as [string, string, string, string, string, string, string, string]
    const label = { half, key, title, must: groups(must), nice: groups(nice), unclear: new Set(groups(unclear).flat()), years: years === '-' ? null : Number(years), level }
    for (const slug of [...label.must.flat(), ...label.nice.flat(), ...label.unclear]) if (!SKILL_BY_SLUG.has(slug)) throw new Error(`${key}: unknown skill ${slug}`)
    return label
  })
}

export const texts = (): Record<string, Posting> | null => existsSync(TEXTS) ? JSON.parse(readFileSync(TEXTS, 'utf8')) : null

/** Skill sets that stand in for the people using the app. */
const PEOPLE = [
  ['html', 'css', 'javascript', 'react', 'nodejs', 'sql', 'git'],
  ['java', 'spring', 'sql', 'git', 'dsa', 'oop', 'rest'],
  ['python', 'sql', 'pandas', 'numpy', 'statistics', 'excel', 'powerbi', 'ml'],
  ['linux', 'aws', 'docker', 'python', 'git', 'bash', 'cicd', 'networking'],
  ['c', 'cpp', 'python', 'dsa', 'sql', 'git'],
  ['python', 'java', 'javascript', 'react', 'nodejs', 'sql', 'git', 'docker', 'aws', 'rest', 'dsa', 'linux'],
].map((skills) => closure(skills))

class Tally {
  right = 0; wrong = 0; missed = 0
  add(got: Set<string>, want: Set<string>) {
    for (const s of got) if (want.has(s)) this.right++; else this.wrong++
    for (const s of want) if (!got.has(s)) this.missed++
  }
  get precision() { return this.right / (this.right + this.wrong) }
  get recall() { return this.right / (this.right + this.missed) }
  get f1() { return 2 * this.right / (2 * this.right + this.wrong + this.missed) }
}

export function measure(rows: Label[], postings: Record<string, Posting>) {
  const found = new Tally(), must = new Tally()
  let jobs = 0, years = 0, level = 0, levelled = 0, error = 0, scored = 0, verdicts = 0, agreed = 0
  const notes: string[] = []
  for (const row of rows) {
    const post = postings[row.key]
    if (!post) continue
    jobs++
    const got = extractJobSkills(post.description, post.company, post.title).filter((k) => !row.unclear.has(k.slug))
    const gotAll = new Set(got.map((k) => k.slug)), gotMust = new Set(got.filter((k) => k.required).map((k) => k.slug))
    const wantMust = new Set(row.must.flat()), wantAll = new Set([...wantMust, ...row.nice.flat()])
    found.add(gotAll, wantAll); must.add(gotMust, wantMust)
    const diff = [...[...wantAll].filter((s) => !gotAll.has(s)).map((s) => `-${s}`), ...[...gotAll].filter((s) => !wantAll.has(s)).map((s) => `+${s}`),
      ...[...wantAll].filter((s) => gotAll.has(s) && wantMust.has(s) !== gotMust.has(s)).map((s) => `${s} should be ${wantMust.has(s) ? 'a must' : 'optional'}`)]
    if (diff.length) notes.push(`${row.title.slice(0, 44).padEnd(46)}${diff.join(', ')}`)

    const min = extractYears(post.description, post.title)?.min ?? null
    if (min === row.years) years++
    if (row.level !== '?') { levelled++; if ((classifyLevel(post.title, min) ?? '-') === row.level) level++ }

    // What people see is a score, so compare the one they get with the one the labels would give.
    let grp = 0
    const seen = new Set<string>()
    const want = [...row.must.map((g) => [g, true] as const), ...row.nice.map((g) => [g, false] as const)].flatMap(([g, required]) => {
      const id = g.length > 1 ? ++grp : null
      return g.filter((slug) => !seen.has(slug) && seen.add(slug)).map((slug) => ({ slug, required, grp: id }))
    })
    const a = units(want), b = units(got), strong = (u: typeof a, who: (typeof PEOPLE)[number]) => u.length >= MIN_UNITS && isStrong(score(u, who)!)
    for (const who of PEOPLE) {
      verdicts++; if (strong(a, who) === strong(b, who)) agreed++
      if (a.length >= MIN_UNITS && b.length >= MIN_UNITS) { scored++; error += Math.abs(score(a, who)! - score(b, who)!) }
    }
  }
  return { jobs, found, must, years: years / jobs, level: level / levelled, scoreError: error / scored, verdicts: agreed / verdicts, notes }
}
