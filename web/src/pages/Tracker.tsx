import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { STAGES, type Stage } from '../../../shared/taxonomy'
import { ago, api, plural, useMe, type Application } from '../api'
import { AuthPanel, Empty, ErrorNote, Loading } from '../ui'

const NAMES: Record<Stage, string> = { saved: 'Saved', applied: 'Applied', interview: 'Interview', offer: 'Offer', rejected: 'Not selected' }
type Board = { applications: Application[]; reached: Partial<Record<Stage, number>> }

function Card({ app, change, remove }: { app: Application; change: (c: { stage?: Stage; notes?: string }) => void; remove: () => void }) {
  const [notes, setNotes] = useState<string | null>(null)
  const waiting = app.stage === 'applied' ? Math.floor((Date.now() - new Date(app.updatedAt).getTime()) / 86_400_000) : 0
  return (
    <li className="card" draggable={notes === null} onDragStart={(e) => { e.dataTransfer.setData('text/plain', String(app.id)); e.dataTransfer.effectAllowed = 'move' }}>
      <h3>{app.jobId ? <Link to={`/jobs/${app.jobId}`}>{app.title}</Link> : app.url ? <a href={app.url} target="_blank" rel="noopener noreferrer">{app.title}</a> : app.title}</h3>
      <p>{app.company}{app.jobClosed && <span className="needs"> (posting closed)</span>}</p>
      {notes === null ? app.notes && <p className="notes">{app.notes}</p> : (
        <form onSubmit={(e) => { e.preventDefault(); change({ notes }); setNotes(null) }}>
          <textarea aria-label={`Notes for ${app.title}`} value={notes} maxLength={5000} rows={4} autoFocus onChange={(e) => setNotes(e.target.value)} />
          <button className="button">Save notes</button> <button type="button" className="link" onClick={() => setNotes(null)}>Cancel</button>
        </form>
      )}
      {waiting >= 7 ? <p className="nudge">No news for {waiting} days. A short, polite follow-up can help.</p> : <p className="quiet">Updated {ago(app.updatedAt)}</p>}
      <div className="card-actions">
        <select aria-label={`Stage for ${app.title}`} value={app.stage} onChange={(e) => change({ stage: e.target.value as Stage })}>{STAGES.map((s) => <option key={s} value={s}>{NAMES[s]}</option>)}</select>
        {notes === null && <button className="link" onClick={() => setNotes(app.notes)}>{app.notes ? 'Edit notes' : 'Add notes'}</button>}
        <button className="link" aria-label={`Remove ${app.title}`} onClick={() => { if (confirm(`Remove “${app.title}” and its notes from your tracker?`)) remove() }}>Remove</button>
      </div>
    </li>
  )
}

export default function Tracker() {
  const qc = useQueryClient()
  const { data: user, isPending } = useMe()
  const [adding, setAdding] = useState(false)
  const [over, setOver] = useState<Stage | null>(null)
  const { data, error, refetch } = useQuery({ queryKey: ['applications'], queryFn: () => api<Board>('/applications'), enabled: Boolean(user) })
  const refresh = () => qc.invalidateQueries({ queryKey: ['applications'] })
  const change = useMutation({
    // Changes run one at a time, each against the newest version we hold. Otherwise a quick second
    // edit would carry the first one's version and be refused as a conflict.
    scope: { id: 'applications' },
    mutationFn: ({ app, ...input }: { app: Application; stage?: Stage; notes?: string }) => {
      const version = qc.getQueryData<Board>(['applications'])?.applications.find((a) => a.id === app.id)?.version ?? app.version
      return api<Application>(`/applications/${app.id}`, 'PATCH', { ...input, version })
    },
    onSuccess: (saved) => { qc.setQueryData<Board>(['applications'], (b) => b && { ...b, applications: b.applications.map((a) => (a.id === saved.id ? { ...a, version: saved.version, updatedAt: saved.updatedAt } : a)) }) },
    // Moves the card at once and puts it back if the server refuses.
    onMutate: async ({ app, ...input }) => {
      await qc.cancelQueries({ queryKey: ['applications'] })
      const before = qc.getQueryData<Board>(['applications'])
      qc.setQueryData<Board>(['applications'], (b) => b && { ...b, applications: b.applications.map((a) => (a.id === app.id ? { ...a, ...input } : a)) })
      return { before }
    },
    onError: (_e, _v, ctx) => { if (ctx?.before) qc.setQueryData(['applications'], ctx.before) },
    onSettled: refresh,
  })
  const remove = useMutation({ mutationFn: (id: number) => api(`/applications/${id}`, 'DELETE'), onSettled: refresh })
  const add = useMutation({ mutationFn: (input: object) => api('/applications', 'POST', input), onSuccess: () => { setAdding(false); void refresh() } })

  if (isPending) return <Loading what="tracker" />
  if (!user) return <AuthPanel reason="Keep every application in one place and see when to follow up. It needs somewhere to save them." />
  const apps = data?.applications ?? []
  const reached = (s: Stage) => data?.reached[s] ?? 0
  return (
    <>
      <div className="title-row"><h1>Your applications</h1><button className="button" onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : 'Add application'}</button></div>
      {adding && (
        <form className="add" onSubmit={(e) => { e.preventDefault(); add.mutate(Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => v !== ''))) }}>
          <label>Job title<input name="title" required maxLength={200} autoFocus /></label>
          <label>Company<input name="company" required maxLength={120} /></label>
          <label>Link (optional)<input name="url" type="url" placeholder="https://" /></label>
          <label>Stage<select name="stage" defaultValue="applied">{STAGES.map((s) => <option key={s} value={s}>{NAMES[s]}</option>)}</select></label>
          <button className="button" disabled={add.isPending}>Save application</button>
          <ErrorNote error={add.error} />
        </form>
      )}
      <ErrorNote error={error} retry={() => void refetch()} />
      <ErrorNote error={change.error ?? remove.error} />
      {!data && !error && <Loading what="applications" />}
      {data && !apps.length && !adding && <Empty title="Nothing tracked yet"><p>Save a job from the list, or add one you found elsewhere. You’ll see here when it’s time to follow up.</p><Link className="button" to="/jobs">Browse jobs</Link></Empty>}
      {apps.length > 0 && (
        <>
          {reached('applied') > 0 && <p className="lead">You’ve applied to {plural(reached('applied'), 'job')}{reached('interview') > 0 && <>, and {reached('interview')} led to an interview</>}.{reached('offer') > 0 && <> You have {plural(reached('offer'), 'offer')}.</>}</p>}
          <div className="board">
            {STAGES.map((s) => {
              const cards = apps.filter((a) => a.stage === s)
              return (
                <section key={s} className={over === s ? 'column over' : 'column'} aria-label={NAMES[s]}
                  onDragOver={(e) => { e.preventDefault(); setOver(s) }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null) }}
                  onDrop={(e) => { e.preventDefault(); setOver(null); const app = apps.find((a) => a.id === Number(e.dataTransfer.getData('text/plain'))); if (app && app.stage !== s) change.mutate({ app, stage: s }) }}>
                  <h2>{NAMES[s]} <span className="quiet">{cards.length}</span></h2>
                  <ul>{cards.map((a) => <Card key={a.id} app={a} change={(c) => change.mutate({ app: a, ...c })} remove={() => remove.mutate(a.id)} />)}</ul>
                </section>
              )
            })}
          </div>
        </>
      )}
    </>
  )
}
