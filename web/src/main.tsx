import '@fontsource-variable/anek-latin/wdth.css'
import '@fontsource/hind/400.css'
import '@fontsource/hind/600.css'
import './style.css'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { Component, lazy, StrictMode, Suspense, useEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router'
import { ago, api, ApiError, useAuth, useMe, useOverview } from './api'
import { AuthPanel, Empty, Loading } from './ui'
import Planner from './pages/Planner'

const Jobs = lazy(() => import('./pages/Jobs'))
const Market = lazy(() => import('./pages/Market'))
const Tracker = lazy(() => import('./pages/Tracker'))
const Alerts = lazy(() => import('./pages/Alerts'))
const News = lazy(() => import('./pages/News'))

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500) } } })

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override render() {
    return this.state.failed ? <Empty page title="This page stopped working"><p>Reload to start it again. Anything you saved is safe.</p><button className="button" onClick={() => location.reload()}>Reload</button></Empty> : this.props.children
  }
}

function toggleTheme() {
  const root = document.documentElement
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  root.dataset.theme = dark ? 'light' : 'dark'
  try { localStorage.setItem('theme', root.dataset.theme) } catch { /* the choice lasts until reload */ }
}

function Header() {
  const { data: user } = useMe()
  const logout = useAuth('logout')
  const { data } = useQuery({ queryKey: ['alerts'], queryFn: () => api<{ notifications: { read: boolean }[] }>('/alerts'), enabled: Boolean(user) })
  const unread = data?.notifications.filter((n) => !n.read).length ?? 0
  return (
    <header className="top">
      <Link to="/" className="brand"><img src="/icon.svg" alt="" width="28" height="28" />SkillRadar</Link>
      <nav aria-label="Main">
        <NavLink to="/" end>Plan</NavLink><NavLink to="/jobs">Jobs</NavLink><NavLink to="/market">Market</NavLink>
        <NavLink to="/tracker">Tracker</NavLink><NavLink to="/alerts">Alerts{unread > 0 && <span className="count" aria-label={`${unread} unread`}>{unread}</span>}</NavLink><NavLink to="/news">News</NavLink>
      </nav>
      <div className="who">
        <button className="link" onClick={toggleTheme}>Light or dark</button>
        {user && !user.guest ? <button className="link" onClick={() => logout.mutate()}>Sign out {user.name.split(' ')[0]}</button> : <Link to="/account">{user ? 'Save guest work' : 'Sign in'}</Link>}
      </div>
    </header>
  )
}

function Footer() {
  const { data } = useOverview()
  const run = data?.lastRun
  return <footer>{run && <p>Postings last checked {ago(run.finishedAt)}: {run.ok} of {run.boards} company boards answered.</p>}<p>Jobs come from the companies’ own public job boards. Apply on their sites, not here.</p></footer>
}

function Account() {
  const { data: user, isPending } = useMe()
  if (isPending) return <Loading what="your account" />
  if (user && !user.guest) return <Empty page title={`Signed in as ${user.name}`}><p>{user.email}</p><Link className="button" to="/">Go to your plan</Link></Empty>
  return <AuthPanel reason={user ? 'Your skills, tracked jobs and alerts come with you.' : 'Keep your skills, tracked jobs and alerts on every device.'} />
}

function App() {
  const { pathname } = useLocation()
  useEffect(() => { if (!pathname.startsWith('/jobs')) scrollTo(0, 0) }, [pathname])
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <Header />
      <main id="main" tabIndex={-1}>
        <Boundary key={pathname.split('/')[1]}>
          <Suspense fallback={<Loading what="page" />}>
            <Routes>
              <Route path="/" element={<Planner />} />
              <Route path="/jobs/:id?" element={<Jobs />} />
              <Route path="/market" element={<Market />} />
              <Route path="/tracker" element={<Tracker />} />
              <Route path="/alerts" element={<Alerts />} />
              <Route path="/news" element={<News />} />
              <Route path="/account" element={<Account />} />
              <Route path="*" element={<Empty page title="There’s no page here"><Link className="button" to="/">Go to your plan</Link></Empty>} />
            </Routes>
          </Suspense>
        </Boundary>
      </main>
      <Footer />
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={client}><BrowserRouter><App /></BrowserRouter></QueryClientProvider></StrictMode>)
