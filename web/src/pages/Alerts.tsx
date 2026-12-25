import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { ago, api, useAlerts, useMe, usePageTitle } from '../api'
import { AuthPanel, Empty, ErrorNote, Loading } from '../ui'

export default function Alerts() {
  usePageTitle('Alerts')
  const qc = useQueryClient()
  const { data: user, isPending } = useMe()
  const { data, error, refetch } = useAlerts()
  const act = useMutation({ mutationFn: ([path, method, body]: [string, string, unknown?]) => api(path, method, body), onSettled: () => qc.invalidateQueries({ queryKey: ['alerts'] }) })
  if (isPending) return <Loading what="alerts" />
  if (!user) return <AuthPanel reason="Alerts watch for new jobs while you’re away, so they need an account." />
  if (!data) return error ? <ErrorNote error={error} retry={() => void refetch()} /> : <Loading what="alerts" />
  if (!data.alerts.length && !data.notifications.length) return (
    <Empty page title="You aren’t watching anything yet">
      <p>Filter the jobs page to what you want, then choose “Watch this search”. New matches show up here and on the bell.</p>
      <Link className="button" to="/jobs?level=early">Browse jobs</Link>
    </Empty>
  )
  return (
    <>
      <h1>Alerts</h1>
      <ErrorNote error={act.error} />
      <div className="two">
        <section>
          <h2>New jobs for you</h2>
          {data.notifications.length === 0 && <p>Nothing yet. Job boards are checked once a day, and new matches appear here.</p>}
          {data.notifications.some((n) => !n.read) && <button className="link" onClick={() => act.mutate(['/notifications/read', 'POST', {}])}>Mark all as read</button>}
          <ul className="notes-list">{data.notifications.map((n) => <li key={n.id} className={n.read ? '' : 'unread'}><h3>{n.title}</h3><ul>{n.jobs.map((j) => <li key={j.id}><Link to={`/jobs/${j.id}`}>{j.title}</Link>, {j.company}</li>)}</ul><p className="quiet">{ago(n.createdAt)}</p></li>)}</ul>
        </section>
        <section>
          <h2>What you’re watching</h2>
          <ul className="alert-list">{data.alerts.map((a) => (
            <li key={a.id}><div><strong>{a.name}</strong>{!a.active && ' (paused)'}</div>
              <div className="actions"><button className="link" onClick={() => act.mutate([`/alerts/${a.id}`, 'PATCH', { active: !a.active }])}>{a.active ? 'Pause' : 'Resume'}</button><button className="link" aria-label={`Delete ${a.name}`} onClick={() => act.mutate([`/alerts/${a.id}`, 'DELETE'])}>Delete</button></div></li>
          ))}</ul>
          <p className="after"><Link to="/jobs?level=early">Watch another search</Link></p>
        </section>
      </div>
    </>
  )
}
