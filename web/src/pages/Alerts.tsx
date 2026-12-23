import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { Link } from 'react-router'
import { FAMILIES, LEVELS, SKILLS, skillName, type Family, type Level } from '../../../shared/taxonomy'
import { ago, api, useMe, useOverview } from '../api'
import { AuthPanel, ErrorNote, Loading } from '../ui'

type Filters = { family?: Family; level?: Level; city?: string; skill?: string; remote?: true }
interface Data {
  alerts: { id: number; name: string; filters: Filters; active: boolean }[]
  notifications: { id: number; title: string; read: boolean; createdAt: string; jobs: { id: number; title: string; company: string }[] }[]
}
const describe = (f: Filters) => [f.family && FAMILIES[f.family], f.level && LEVELS[f.level], f.skill && skillName(f.skill), f.city, f.remote && 'Remote'].filter(Boolean).join(', ')

export default function Alerts() {
  const qc = useQueryClient()
  const form = useRef<HTMLFormElement>(null)
  const { data: user, isPending } = useMe()
  const { data: overview } = useOverview()
  const { data, error, refetch } = useQuery({ queryKey: ['alerts'], queryFn: () => api<Data>('/alerts'), enabled: Boolean(user) })
  const act = useMutation({ mutationFn: ([path, method, body]: [string, string, unknown?]) => api(path, method, body), onSettled: () => qc.invalidateQueries({ queryKey: ['alerts'] }) })
  const create = useMutation({ mutationFn: (b: object) => api('/alerts', 'POST', b), onSuccess: () => { form.current?.reset(); void qc.invalidateQueries({ queryKey: ['alerts'] }) } })
  if (isPending) return <Loading what="alerts" />
  if (!user) return <AuthPanel reason="Alerts watch for new jobs while you’re away, so they need an account." />
  const options = (o: [string, string][]) => o.map(([v, t]) => <option key={v} value={v}>{t}</option>)
  return (
    <>
      <h1>Alerts</h1>
      <div className="two">
        <section>
          <h2>New jobs for you</h2>
          <ErrorNote error={error} retry={() => void refetch()} />
          {!data && !error && <Loading what="notifications" />}
          {data?.notifications.length === 0 && <p>Nothing yet. Job boards are checked once a day, and new matches appear here.</p>}
          {data?.notifications.some((n) => !n.read) && <button className="link" onClick={() => act.mutate(['/notifications/read', 'POST', {}])}>Mark all as read</button>}
          <ul className="notes-list">{data?.notifications.map((n) => <li key={n.id} className={n.read ? '' : 'unread'}><h3>{n.title}</h3><ul>{n.jobs.map((j) => <li key={j.id}><Link to={`/jobs/${j.id}`}>{j.title}</Link>, {j.company}</li>)}</ul><p className="quiet">{ago(n.createdAt)}</p></li>)}</ul>
        </section>
        <section>
          <h2>Create an alert</h2>
          <form ref={form} className="stack" onSubmit={(e) => {
            e.preventDefault()
            const { name, ...filters } = Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => v !== ''))
            create.mutate({ name, filters })
          }}>
            <label>Name<input name="name" required maxLength={80} placeholder="Python jobs in Bengaluru" /></label>
            <label>Role<select name="family"><option value="">Any role</option>{options(Object.entries(FAMILIES))}</select></label>
            <label>Level<select name="level"><option value="">Any level</option>{options(Object.entries(LEVELS))}</select></label>
            <label>Skill<select name="skill"><option value="">Any skill</option>{options(SKILLS.map((s): [string, string] => [s.slug, s.name]).sort((a, b) => a[1].localeCompare(b[1])))}</select></label>
            <label>City<select name="city"><option value="">All of India</option>{options(overview?.cities.map((c) => [c.city, c.city]) ?? [])}</select></label>
            <label className="check"><input type="checkbox" name="remote" value="true" />Remote only</label>
            <ErrorNote error={create.error} />
            <button className="button" disabled={create.isPending}>Create alert</button>
          </form>
          <ErrorNote error={act.error} />
          {data && data.alerts.length > 0 && <><h2>Your alerts</h2><ul className="alert-list">{data.alerts.map((a) => (
            <li key={a.id}><div><strong>{a.name}</strong>{!a.active && ' (paused)'}<br /><span className="quiet">{describe(a.filters)}</span></div>
              <div><button className="link" onClick={() => act.mutate([`/alerts/${a.id}`, 'PATCH', { active: !a.active }])}>{a.active ? 'Pause' : 'Resume'}</button> <button className="link" aria-label={`Delete ${a.name}`} onClick={() => act.mutate([`/alerts/${a.id}`, 'DELETE'])}>Delete</button></div></li>
          ))}</ul></>}
        </section>
      </div>
    </>
  )
}
