import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router'
import { api, useAuth, useMe, usePageTitle } from '../api'
import { AuthPanel, ErrorNote, Loading } from '../ui'

function Data({ guest }: { guest: boolean }) {
  const qc = useQueryClient()
  const go = useNavigate()
  const remove = useMutation({ mutationFn: () => api('/me', 'DELETE'), onSuccess: () => { qc.removeQueries({ predicate: (q) => !['catalog', 'job'].includes(q.queryKey[0] as string) }); qc.setQueryData(['me'], null); void go('/') } })
  return (
    <section>
      <h2>Your data</h2>
      <p>Everything SkillRadar holds about you is in this file: skills, tracked jobs with their notes and history, and alerts.</p>
      <div className="actions">
        <a className="button plain" href="/api/me/export" download>Download my data</a>
        <button className="button plain danger" disabled={remove.isPending} onClick={() => { if (confirm(`Delete ${guest ? 'your guest work' : 'your account'}? Tracked jobs, notes and alerts are erased for good.`)) remove.mutate() }}>{guest ? 'Delete my guest work' : 'Delete my account'}</button>
      </div>
      <ErrorNote error={remove.error} />
    </section>
  )
}

export default function Account() {
  const { data: user, isPending } = useMe()
  const qc = useQueryClient()
  const logout = useAuth('logout')
  const renew = useMutation({ mutationFn: (password: string) => api<{ recoveryCode: string }>('/me/recovery-code', 'POST', { password }), onSuccess: ({ recoveryCode }) => { qc.setQueryData(['recovery'], recoveryCode); scrollTo(0, 0) } })
  usePageTitle('Your account')
  if (isPending) return <Loading what="your account" />
  if (!user || user.guest) return <><AuthPanel reason={user ? 'Your skills, tracked jobs and alerts come with you.' : 'Keep your skills, tracked jobs and alerts on every device.'} />{user && <Data guest />}</>
  return (
    <div className="account">
      <h1>{user.name}</h1>
      <p>{user.email}</p>
      <button className="button plain" onClick={() => logout.mutate()}>Sign out</button>
      <section>
        <h2>Recovery code</h2>
        <p>It lets you set a new password if you forget yours. Lost it? Make a new one, and the old one stops working.</p>
        <form onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; renew.mutate(String(new FormData(form).get('password')), { onSuccess: () => form.reset() }) }}>
          <label>Your password<input name="password" type="password" autoComplete="current-password" required /></label>
          <button className="button plain" disabled={renew.isPending}>Make a new code</button>
        </form>
        <ErrorNote error={renew.error} />
      </section>
      <Data guest={false} />
      <p className="quiet"><Link to="/privacy">What we store and why</Link></p>
    </div>
  )
}
