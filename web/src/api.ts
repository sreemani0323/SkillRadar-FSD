import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import type { JobSkill } from '../../shared/extract'
import type { Family, Level, Stage } from '../../shared/taxonomy'
import { SKILL_BY_SLUG } from '../../shared/taxonomy'

export class ApiError extends Error { constructor(message: string, public status: number) { super(message) } }

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, { method, ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
  } catch { throw new ApiError('Can’t reach the server. Check your connection and try again.', 0) }
  const data = await res.json().catch(() => null)
  if (!res.ok || data === null) throw new ApiError(data?.error ?? 'The server sent an unexpected reply. Try again in a moment.', res.status)
  return data
}

export interface User { name: string; email: string | null; guest: boolean; skills: string[]; targetFamily: Family }
export interface Job {
  id: number; title: string; family: Family; level: Level | null; minYears: number | null; maxYears: number | null; location: string; remote: boolean
  url: string; postedAt: string; closedAt: string | null; company: string; companySlug: string; skills: JobSkill[]; score: number | null
}
export interface JobDetail extends Job { description: string; application: { id: number; stage: Stage } | null }
export interface Application { id: number; jobId: number | null; title: string; company: string; url: string | null; stage: Stage; notes: string; version: number; createdAt: string; updatedAt: string; jobClosed: boolean | null }
export interface Overview {
  jobs: number; companies: number; fresher: number; week: number
  companyList: { slug: string; name: string; jobs: number }[]; cities: { city: string; jobs: number }[]; families: { family: Family; jobs: number }[]
  lastRun: { finishedAt: string; added: number; closed: number; ok: number; boards: number } | null
}

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<{ user: User | null }>('/me').then((r) => r.user), staleTime: Infinity })
export const useOverview = () => useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('/overview'), staleTime: 300_000 })

// Before someone has an account their skills live in this browser only.
const KEY = 'skills'
const EMPTY: string[] = []
let cache: { raw: string | null; value: string[] } = { raw: null, value: EMPTY }
const listeners = new Set<() => void>()
function readLocal(): string[] {
  let raw: string | null = null
  try { raw = localStorage.getItem(KEY) } catch { return cache.value }
  if (raw === cache.raw) return cache.value
  let value = EMPTY
  try { value = (JSON.parse(raw ?? '[]') as string[]).filter((s) => SKILL_BY_SLUG.has(s)) } catch { /* ignore a corrupted value */ }
  cache = { raw, value }
  return value
}
function writeLocal(skills: string[]) {
  const raw = JSON.stringify(skills)
  try { localStorage.setItem(KEY, raw) } catch { /* private mode: keep it in memory */ }
  cache = { raw, value: skills }
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const localSkills = readLocal

export function useSkills() {
  const qc = useQueryClient()
  const { data: user, isPending } = useMe()
  const local = useSyncExternalStore(subscribe, readLocal)
  const save = useMutation({
    mutationFn: (skills: string[]) => api('/me', 'PATCH', { skills }),
    scope: { id: 'skills' }, // Runs saves in order, so the last click is what sticks.
    onMutate: (skills) => { qc.setQueryData<User | null>(['me'], (u) => u && { ...u, skills }) },
    onError: () => qc.invalidateQueries({ queryKey: ['me'] }),
  })
  return {
    ready: !isPending,
    skills: user ? user.skills : local,
    setSkills: (skills: string[]) => { if (user) save.mutate(skills); else writeLocal(skills) },
    error: save.error,
  }
}

/** Signing in changes who every answer belongs to, so everything personal is fetched again. */
export function useAuth(action: 'login' | 'register' | 'guest' | 'logout') {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: object | void) => {
      const { user } = await api<{ user?: User }>(`/auth/${action}`, 'POST', action === 'guest' ? { skills: localSkills() } : input ?? {})
      if (user && !user.skills.length && localSkills().length) return (await api<{ user: User }>('/me', 'PATCH', { skills: localSkills() })).user
      return user ?? null
    },
    onSuccess: (user) => { qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' && q.queryKey[0] !== 'overview' }); qc.setQueryData(['me'], user) },
  })
}

export const ago = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (mins < 60) return mins < 2 ? 'just now' : `${mins} minutes ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`
  const days = Math.round(hours / 24)
  if (days < 45) return days === 1 ? 'yesterday' : `${days} days ago`
  return `${Math.round(days / 30)} months ago`
}
export const percent = (n: number) => `${Math.round(n * 100)}%`
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`
