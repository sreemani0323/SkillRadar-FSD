import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { describe, EARLY_LABEL, isOld, matcher, OLD_DAYS, unpack, type JobFilters } from '../../../shared/filter'
import { closure, FAMILIES, LEVELS, SKILL_BY_SLUG, skillName, type Stage } from '../../../shared/taxonomy'
import { ago, api, ApiError, plural, useAlerts, useAuth, useBoard, useMe, usePageTitle, useSkills, useWatch, type JobDetail } from '../api'
import { byFit, fitOf, useCatalog } from '../catalog'
import { Asks, Empty, ErrorNote, JobRow, Loading, place, years } from '../ui'

const PAGE = 20
const wideQuery = matchMedia('(min-width: 60.01rem)')
const useWide = () => useSyncExternalStore((l) => { wideQuery.addEventListener('change', l); return () => wideQuery.removeEventListener('change', l) }, () => wideQuery.matches)

function Detail({ id, focus }: { id: number; focus: boolean }) {
  const qc = useQueryClient()
  const { data: user } = useMe()
  const heading = useRef<HTMLHeadingElement>(null)
  const [left, setLeft] = useState(false)
  // The catalogue already holds everything but the text, so the page opens at once and the text follows.
  const listed = useCatalog().data?.byId.get(id)
  const { data: full, error, refetch } = useQuery({ queryKey: ['job', id], queryFn: () => api<JobDetail>(`/jobs/${id}`), staleTime: 600_000 })
  const { data: board } = useBoard()
  const tracked = board?.applications.some((a) => a.jobId === id)
  const guest = useAuth('guest')
  const track = useMutation({
    mutationFn: async (stage: Stage) => {
      // Tracking shouldn't start with a form. A guest account can be kept by registering later.
      if (!user) await guest.mutateAsync()
      return api('/applications', 'POST', { jobId: id, stage })
    },
    onSuccess: async () => {
      // Signing in as a guest already started reading the tracker. That read may predate the save, and
      // invalidating alone would settle for it, so drop it first.
      await qc.cancelQueries({ queryKey: ['applications'] })
      await qc.invalidateQueries({ queryKey: ['applications'] })
    },
  })
  const job = full ?? listed
  const ready = Boolean(job)
  useEffect(() => { if (focus && ready) heading.current?.focus({ preventScroll: true }) }, [ready, focus])
  usePageTitle(focus && job ? `${job.title} at ${job.company}` : 'Jobs')
  const back = <Link className="back" to={{ pathname: '/jobs', search: location.search }}>Back to results</Link>
  if (!job) return error ? <div className="detail">{back}<ErrorNote error={error} {...(error instanceof ApiError && error.status === 404 ? {} : { retry: () => void refetch() })} /></div> : <Loading what="job" />
  return (
    <article className="detail">
      {back}
      <h2 ref={heading} tabIndex={-1}>{job.title}</h2>
      <p className="where"><strong>{job.company}</strong>, {place(job)}</p>
      <p className="job-facts"><span>{years(job)}</span><span>Posted {ago(job.postedAt)}</span></p>
      {!full?.closedAt && isOld(job) && <p className="old-note"><strong>This may be filled already.</strong> {job.company} still lists it, but it went up {ago(job.postedAt)}. Try newer jobs first.</p>}
      {listed && listed.also.length > 0 && <p className="quiet">Also listed for {listed.also.map((a, i) => <span key={a.id}>{i > 0 && ', '}<Link to={`/jobs/${a.id}`}>{a.location}</Link></span>)}</p>}
      {full?.closedAt && <p className="error">This job has closed.</p>}
      <div className="actions stick">
        {full ? !full.closedAt && <a className="button" href={full.url} target="_blank" rel="noopener noreferrer" onClick={() => setLeft(true)}>Apply at {job.company}</a> : <button className="button" disabled>Apply at {job.company}</button>}
        {tracked ? <Link className="button plain" to="/tracker">In your tracker</Link> : <button className="button plain" disabled={track.isPending} onClick={() => track.mutate('saved')}>Save for later</button>}
      </div>
      {left && !tracked && <div className="asked" role="status"><p>Did you apply?</p><div className="actions"><button className="button" disabled={track.isPending} onClick={() => track.mutate('applied')}>Yes, track it</button><button className="button plain" onClick={() => setLeft(false)}>Not yet</button></div></div>}
      <ErrorNote error={track.error} />
      <Asks skills={full?.skills ?? unpack(listed!.skills)} job={job} />
      {full ? <div className="description">{full.description.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div> : error ? <ErrorNote error={error} retry={() => void refetch()} /> : <Loading what="the full posting" />}
    </article>
  )
}

/** Reads filters from the address. Anything unknown is dropped, because links get edited and shared. */
function readFilters(p: URLSearchParams): JobFilters {
  const f: JobFilters = {}
  const level = p.get('level') ?? '', family = p.get('family') ?? '', skill = p.get('skill') ?? ''
  if (p.get('q')?.trim()) f.q = p.get('q')!.trim().slice(0, 100)
  if (level === 'early' || Object.hasOwn(LEVELS, level)) f.level = level as NonNullable<JobFilters['level']>
  if (Object.hasOwn(FAMILIES, family)) f.family = family as NonNullable<JobFilters['family']>
  if (SKILL_BY_SLUG.has(skill)) f.skill = skill
  if (p.get('city')) f.city = p.get('city')!
  if (p.get('company')) f.company = p.get('company')!
  if (p.get('remote') === 'true') f.remote = true
  if (Number(p.get('days')) > 0) f.days = Number(p.get('days'))
  return f
}

function WatchSearch({ filters, company }: { filters: JobFilters; company?: string }) {
  const watch = useWatch()
  const { data } = useAlerts()
  // "Posted this week" makes no sense for an alert, which only ever sees new jobs.
  const { days: _, ...f } = filters
  if (!Object.keys(f).length) return null
  const same = (a: JobFilters) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(f).sort())
  if (watch.isSuccess || data?.alerts.some((a) => a.active && same(a.filters))) return <p role="status">You’re watching this search. <Link to="/alerts">See your alerts</Link></p>
  return <><button className="link" disabled={watch.isPending} onClick={() => watch.mutate({ name: describe(f, company), filters: f })}>Watch this search for new jobs</button><ErrorNote error={watch.error} /></>
}

export default function Jobs() {
  const { id } = useParams()
  const wide = useWide()
  const [params, setParams] = useSearchParams()
  const { data, error, refetch } = useCatalog()
  const { skills } = useSkills()
  const known = useMemo(() => closure(skills), [skills])
  const query = params.toString()
  const filters = useMemo(() => readFilters(new URLSearchParams(query)), [query])
  const newest = params.get('sort') === 'new' || !skills.length
  const settled = useDeferredValue(filters)
  const found = useMemo(() => {
    const fits = data?.jobs.filter(matcher(settled)).map((j) => fitOf(j, known))
    return newest ? fits : fits?.sort(byFit) // the catalogue already comes newest first
  }, [data, settled, known, newest])
  const old = found?.filter((f) => isOld(f.job)).length ?? 0
  const pages = Math.max(1, Math.ceil((found?.length ?? 0) / PAGE))
  const page = Math.min(pages, Math.max(1, Math.floor(Number(params.get('page')) || 1)))
  const shown = found?.slice((page - 1) * PAGE, page * PAGE) ?? []

  const set = (key: string, value: string) => setParams((p) => { const n = new URLSearchParams(p); if (value) n.set(key, value); else n.delete(key); if (key !== 'page') n.delete('page'); return n }, { replace: key === 'q' })
  const select = (key: string, label: string, any: string, options: [string, string][]) => (
    <label>{label}<select value={params.get(key) ?? ''} onChange={(e) => set(key, e.target.value)}><option value="">{any}</option>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
  )
  // With room for two panes, an empty one is wasted: open the first result.
  const open = id ? Number(id) : wide ? shown[0]?.job.id : undefined
  const hidden = ['city', 'company', 'days', 'sort', 'remote'].filter((k) => params.get(k)).length
  const turn = (to: number) => { set('page', String(to)); scrollTo(0, 0) }
  return (
    <div className={id ? 'jobs open' : 'jobs'}>
      {id && !wide && <h1 className="sr">Jobs</h1>}
      <section className="results">
        <h1>Jobs</h1>
        <search className="filters">
          <label className="wide">Search<input type="search" value={params.get('q') ?? ''} placeholder="Title, company or skill" onChange={(e) => set('q', e.target.value)} /></label>
          {select('level', 'Experience', 'Any', [['early', EARLY_LABEL], ...Object.entries(LEVELS)])}
          {select('family', 'Role', 'Any role', Object.entries(FAMILIES))}
          <details className="wide" open={hidden > 0 || undefined}><summary>More filters{hidden > 0 && ` (${hidden} on)`}</summary><div className="filters">
            {select('city', 'City', 'All of India', data?.cities.map(([c, n]) => [c, `${c} (${n})`]) ?? [])}
            {select('company', 'Company', 'Any company', data?.companies.map((c) => [c.slug, `${c.name} (${c.jobs})`]) ?? [])}
            {select('days', 'Posted', 'Any time', [['7', 'In the last week'], ['30', 'In the last month'], ['90', 'In the last 3 months']])}
            {select('sort', 'Order', skills.length ? 'Best fit' : 'Newest', skills.length ? [['new', 'Newest']] : [])}
            <label className="check"><input type="checkbox" checked={params.get('remote') === 'true'} onChange={(e) => set('remote', e.target.checked ? 'true' : '')} />Remote only</label>
          </div></details>
        </search>
        {filters.skill && <p><span className="chip">Asks for {skillName(filters.skill)}<button aria-label="Remove skill filter" onClick={() => set('skill', '')}>×</button></span></p>}
        <ErrorNote error={error} retry={() => void refetch()} />
        {!data && !error && <Loading what="jobs" />}
        {found && <p className="quiet" role="status">{plural(found.length, 'open job')}{skills.length ? !newest && ', best fit first' : <>. <Link to="/">Add your skills</Link> to see which fit.</>}</p>}
        {old > 0 && <p className="quiet">{old === 1 ? '1 was' : `${old} were`} posted over 3 months ago and may be filled. <button className="link" onClick={() => set('days', String(OLD_DAYS))}>Hide {old === 1 ? 'it' : 'them'}</button></p>}
        {data && <WatchSearch key={query} filters={filters} {...(filters.company ? { company: data.companies.find((c) => c.slug === filters.company)?.name ?? filters.company } : {})} />}
        {found?.length === 0 && <Empty title="No open jobs fit those filters"><button className="button" onClick={() => setParams({})}>Clear filters</button></Empty>}
        <h2 className="sr">Results</h2>
        <ul className="job-list">
          {shown.map(({ job, score, away }) => <JobRow key={job.id} job={job} score={skills.length ? score : null} away={away} to={{ pathname: `/jobs/${job.id}`, search: query }} current={job.id === open} />)}
        </ul>
        {pages > 1 && (
          <nav className="pages" aria-label="Pages">
            <button className="button plain" disabled={page <= 1} onClick={() => turn(page - 1)}>Previous</button>
            <span>Page {page} of {pages}</span>
            <button className="button plain" disabled={page >= pages} onClick={() => turn(page + 1)}>Next</button>
          </nav>
        )}
      </section>
      <section className="pane" aria-label="Job details" tabIndex={wide ? 0 : undefined}>{open !== undefined && <Detail key={open} id={open} focus={Boolean(id)} />}</section>
    </div>
  )
}
