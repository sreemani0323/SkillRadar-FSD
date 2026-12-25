import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import type { JobSkill } from '../../shared/extract'
import type { CatalogJob, JobFilters } from '../../shared/filter'
import type { Family, Stage } from '../../shared/taxonomy'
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
export interface JobDetail extends Omit<CatalogJob, 'skills' | 'also' | 'cities'> { skills: JobSkill[]; url: string; closedAt: string | null; description: string }
export interface Application { id: number; jobId: number | null; title: string; company: string; url: string | null; stage: Stage; notes: string; version: number; createdAt: string; updatedAt: string; jobClosed: boolean | null }
export interface Board { applications: Application[]; reached: Partial<Record<Stage, number>> }
export interface Alerts {
  alerts: { id: number; name: string; filters: JobFilters; active: boolean }[]
  notifications: { id: number; title: string; read: boolean; createdAt: string; jobs: { id: number; title: string; company: string }[] }[]
}

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<{ user: User | null }>('/me').then((r) => r.user), staleTime: Infinity })
export const useBoard = () => { const { data: user } = useMe(); return useQuery({ queryKey: ['applications'], queryFn: () => api<Board>('/applications'), enabled: Boolean(user) }) }
export const useAlerts = () => { const { data: user } = useMe(); return useQuery({ queryKey: ['alerts'], queryFn: () => api<Alerts>('/alerts'), enabled: Boolean(user) }) }

/** Saves a search as an alert. The first one quietly starts a guest account, because an alert needs somewhere to live. */
export function useWatch() {
  const qc = useQueryClient()
  const { data: user } = useMe()
  const guest = useAuth('guest')
  return useMutation({
    mutationFn: async (alert: { name: string; filters: JobFilters }) => { if (!user) await guest.mutateAsync(); return api('/alerts', 'POST', alert) },
    onSuccess: async () => { await qc.cancelQueries({ queryKey: ['alerts'] }); await qc.invalidateQueries({ queryKey: ['alerts'] }) },
  })
}

let reports = 0
/** Sends a crash to the server log, so a fault on someone's phone doesn't go unnoticed. Never includes what they typed. */
export function report(error: unknown) {
  if (reports++ >= 3) return
  const e = error instanceof Error ? error : new Error(String(error))
  void fetch('/api/errors', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: e.message.slice(0, 500), stack: (e.stack ?? '').slice(0, 4000), path: location.pathname }) }).catch(() => {})
}
export function usePageTitle(title?: string) { useEffect(() => { document.title = title ? `${title} | SkillRadar` : 'SkillRadar: see which tech jobs fit you' }, [title]) }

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
  const { data: user } = useMe()
  const local = useSyncExternalStore(subscribe, readLocal)
  const save = useMutation({
    mutationFn: (skills: string[]) => api('/me', 'PATCH', { skills }),
    scope: { id: 'skills' }, // Runs saves in order, so the last click is what sticks.
    onMutate: (skills) => { qc.setQueryData<User | null>(['me'], (u) => u && { ...u, skills }) },
    onError: () => qc.invalidateQueries({ queryKey: ['me'] }),
  })
  return {
    skills: user ? user.skills : local,
    setSkills: (skills: string[]) => { if (user) save.mutate(skills); else writeLocal(skills) },
    error: save.error,
  }
}

/** Signing in changes who every answer belongs to, so everything personal is fetched again. */
export function useAuth(action: 'login' | 'register' | 'guest' | 'logout' | 'recover') {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: object | void) => {
      const { user, recoveryCode } = await api<{ user?: User; recoveryCode?: string }>(`/auth/${action}`, 'POST', action === 'guest' ? { skills: localSkills() } : input ?? {})
      if (recoveryCode) qc.setQueryData(['recovery'], recoveryCode)
      if (user && !user.skills.length && localSkills().length) return (await api<{ user: User }>('/me', 'PATCH', { skills: localSkills() })).user
      return user ?? null
    },
    onSuccess: (user) => { qc.removeQueries({ predicate: (q) => !['me', 'catalog', 'job', 'recovery'].includes(q.queryKey[0] as string) }); qc.setQueryData(['me'], user) },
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
