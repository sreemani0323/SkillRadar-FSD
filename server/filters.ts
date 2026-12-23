import { z } from 'zod'
import { FAMILIES, LEVELS, SKILL_BY_SLUG, type Family, type Level } from '../shared/taxonomy'
import { resolveSkill } from '../shared/extract'

const keys = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as [T, ...T[]]
export const familySchema = z.enum(keys<Family>(FAMILIES))
export const levelSchema = z.enum(keys<Level>(LEVELS))
export const skillsSchema = z.array(z.string().refine((s) => SKILL_BY_SLUG.has(s), 'Unknown skill')).max(150).transform((a) => [...new Set(a)])

export const filtersSchema = z.object({
  q: z.string().trim().max(100).optional(),
  family: familySchema.optional(),
  /** "early" is what someone starting out can realistically apply to. */
  level: z.union([levelSchema, z.literal('early')]).optional(),
  city: z.string().max(40).optional(),
  company: z.string().max(60).optional(),
  skill: z.string().max(40).optional(),
  remote: z.union([z.literal('true'), z.literal(true)]).transform(() => true as const).optional(),
})
export type JobFilters = z.infer<typeof filtersSchema>

/** Builds the WHERE clause shared by search, alerts and market stats. Values only ever travel as parameters. */
export function filterSql(f: JobFilters) {
  const params: unknown[] = []
  const p = (v: unknown) => `$${params.push(v)}`
  const where = ['j.closed_at is null', 'j.canonical']
  if (f.q) {
    // "k8s" should find Kubernetes jobs even where the posting never says "k8s".
    const skill = resolveSkill(f.q)
    const text = `j.search @@ websearch_to_tsquery('english', ${p(f.q)})`
    where.push(skill ? `(${text} or exists (select 1 from job_skills s where s.job_id = j.id and s.skill = ${p(skill)}))` : text)
  }
  if (f.family) where.push(`j.family = ${p(f.family)}`)
  if (f.level === 'early') where.push("(j.level is null or j.level in ('intern','fresher','junior'))")
  else if (f.level) where.push(`j.level = ${p(f.level)}`)
  if (f.city) where.push(`${p(f.city)} = any(j.cities)`)
  if (f.company) where.push(`c.slug = ${p(f.company)}`)
  if (f.remote) where.push('j.remote')
  if (f.skill) where.push(`exists (select 1 from job_skills s where s.job_id = j.id and s.skill = ${p(f.skill)})`)
  return { where: where.join(' and '), params }
}
