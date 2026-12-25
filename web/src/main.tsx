import '@fontsource-variable/gabarito/wght.css'
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css'
import './style.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Component, lazy, StrictMode, Suspense, useEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router'
import { ago, ApiError, report, useAlerts, useMe } from './api'
import { useCatalog } from './catalog'
import { Empty, Loading } from './ui'
import { RecoveryNotice } from './Recovery'
import Planner from './pages/Planner'

const Jobs = lazy(() => import('./pages/Jobs'))
const Market = lazy(() => import('./pages/Market'))
const Tracker = lazy(() => import('./pages/Tracker'))
const Alerts = lazy(() => import('./pages/Alerts'))
const Check = lazy(() => import('./pages/Check'))
const Account = lazy(() => import('./pages/Account'))
const Privacy = lazy(() => import('./pages/Privacy'))

addEventListener('error', (e) => report(e.error ?? e.message))
addEventListener('unhandledrejection', (e) => report(e.reason))
// A tab left open across a release asks for files that no longer exist. Loading the new version fixes it, once.
addEventListener('vite:preloadError', (e) => {
  try { if (Date.now() - Number(sessionStorage.getItem('reloaded')) < 60_000) return; sessionStorage.setItem('reloaded', String(Date.now())) } catch { return }
  e.preventDefault(); location.reload()
})

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500) } } })

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override componentDidCatch(error: Error) { report(error) }
  override render() {
    return this.state.failed ? <Empty page title="This page stopped working"><p>Reload to start it again. Anything you saved is safe.</p><button className="button" onClick={() => location.reload()}>Reload</button></Empty> : this.props.children
  }
}

const ICONS = {
  fit: <><circle cx="7" cy="7" r="4" className="fill" /><circle cx="17" cy="7" r="4" /><circle cx="7" cy="17" r="4" /><circle cx="17" cy="17" r="4" /></>,
  jobs: <><rect x="3" y="7.5" width="18" height="12" rx="2" /><path d="M8.5 7.5V5h7v2.5M3 12.5h18" /></>,
  skills: <path d="M4 20v-6M12 20V4M20 20V10" />,
  check: <><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5M8 10.5l2 2 3.5-4" /></>,
  mine: <><rect x="4.5" y="3.5" width="15" height="17" rx="2" /><path d="m8.5 12 2.5 2.5 4.5-5" /></>,
  alerts: <path d="M5.5 17V11a6.5 6.5 0 0 1 13 0v6l1.5 1.5H4L5.5 17ZM10 21h4" />,
}
const Icon = ({ of }: { of: keyof typeof ICONS }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{ICONS[of]}</svg>

function Header() {
  const { data: user } = useMe()
  const unread = useAlerts().data?.notifications.filter((n) => !n.read).length ?? 0
  return (
    <header className="top">
      <Link to="/" className="brand"><img src="/icon.svg" alt="" width="30" height="30" />SkillRadar</Link>
      <nav aria-label="Main">
        <NavLink to="/" end><Icon of="fit" />Your fit</NavLink>
        <NavLink to="/jobs?level=early"><Icon of="jobs" />Jobs</NavLink>
        <NavLink to="/check"><Icon of="check" />Check</NavLink>
        <NavLink to="/market"><Icon of="skills" />Demand</NavLink>
        <NavLink to="/tracker"><Icon of="mine" />Tracker</NavLink>
      </nav>
      <div className="who">
        {user && <NavLink className="bell" to="/alerts" aria-label={unread ? `Alerts, ${unread} unread` : 'Alerts'}><Icon of="alerts" />{unread > 0 && <span className="count" aria-hidden="true">{unread}</span>}</NavLink>}
        <Link to="/account">{!user ? 'Sign in' : user.guest ? 'Save guest work' : user.name.split(' ')[0]}</Link>
      </div>
    </header>
  )
}

function Footer() {
  const run = useCatalog().data?.lastRun
  const late = run && Date.now() - Date.parse(run.finishedAt) > 3 * 86_400_000
  return (
    <footer>
      {run && <p className={late ? 'error' : undefined}>{late ? `Postings haven’t been refreshed for ${Math.floor((Date.now() - Date.parse(run.finishedAt)) / 86_400_000)} days, so some may be gone.` : `Postings last checked ${ago(run.finishedAt)}: ${run.ok} of ${run.boards} company boards answered.`}</p>}
      <p>Jobs come from the companies’ own public job boards. You apply on their sites.</p>
      <p><Link to="/privacy">Privacy</Link></p>
    </footer>
  )
}

function App() {
  const { pathname } = useLocation()
  useEffect(() => { if (!pathname.startsWith('/jobs')) scrollTo(0, 0) }, [pathname])
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <Header />
      <main id="main" tabIndex={-1}>
        <RecoveryNotice />
        <Boundary key={pathname.split('/')[1]}>
          <Suspense fallback={<Loading what="page" />}>
            <Routes>
              <Route path="/" element={<Planner />} />
              <Route path="/jobs/:id?" element={<Jobs />} />
              <Route path="/market" element={<Market />} />
              <Route path="/tracker" element={<Tracker />} />
              <Route path="/alerts" element={<Alerts />} />
              <Route path="/check" element={<Check />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/account" element={<Account />} />
              <Route path="*" element={<Empty page title="There’s no page here"><Link className="button" to="/">See your fit</Link></Empty>} />
            </Routes>
          </Suspense>
        </Boundary>
      </main>
      <Footer />
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={client}><BrowserRouter><App /></BrowserRouter></QueryClientProvider></StrictMode>)
