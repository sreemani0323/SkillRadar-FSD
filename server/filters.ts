import { z } from 'zod'
import { FAMILIES, LEVELS, SKILL_BY_SLUG, type Family, type Level } from '../shared/taxonomy'

const keys = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as [T, ...T[]]
export const familySchema = z.enum(keys<Family>(FAMILIES))
const levelSchema = z.enum(keys<Level>(LEVELS))
const skillSchema = z.string().refine((s) => SKILL_BY_SLUG.has(s), 'Unknown skill')
export const skillsSchema = z.array(skillSchema).max(150).transform((a) => [...new Set(a)])

/** What an alert can watch for. The same shape as JobFilters, which decides whether a job matches. */
export const filtersSchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  family: familySchema.optional(),
  level: z.union([levelSchema, z.literal('early')]).optional(),
  city: z.string().max(40).optional(),
  company: z.string().max(60).optional(),
  skill: skillSchema.optional(),
  remote: z.literal(true).optional(),
  fit: z.literal(true).optional(),
})
