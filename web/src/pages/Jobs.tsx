import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { isStrong, judgeable, oneSkillAway, score, units } from '../../../shared/match'
import { closure, FAMILIES, LEVELS, SKILL_BY_SLUG, skillName, type Stage } from '../../../shared/taxonomy'
import { ago, api, plural, useAuth, useMe, useOverview, useSkills, type Job, type JobDetail } from '../api'
import { Bubble, Empty, ErrorNote, JobRow, Loading, verdict, years } from '../ui'

const wideQuery = matchMedia('(min-width: 60.01rem)')
const useWide = () => useSyncExternalStore((l) => { wideQuery.addEventListener('change', l); return () => wideQuery.removeEventListener('change', l) }, () => wideQuery.matches)

/** The posting's skills as a sheet to fill in. Tapping an empty one says "I know this". */
function Asks({ job }: { job: JobDetail }) {
  const { skills, setSkills } = useSkills()
  const known = useMemo(() => closure(skills), [skills])
  const us = units(job.skills)
  if (!us.length) return null
  const has = (u: { options: string[] }) => u.options.some((o) => known.has(o))
  const have = us.filter(has).length
  const s = judgeable(job.skills) ? score(us, known) ?? 0 : null
  const sheet = (title: string, list: typeof us) => list.length > 0 && (
    <div><h4>{title}</h4><ul className="asks">{list.map((u) => (
      <li key={u.options.join()}>{u.options.map((o, i) => <span key={o}>{i > 0 && ' or '}{known.has(o)
        ? <span className="ask-item on"><Bubble value={1} />{skillName(o)}<span className="sr"> (you have this)</span></span>
        : <button className="ask-item" onClick={() => setSkills([...skills, o])} aria-label={`I know ${skillName(o)}`}><Bubble value={0} />{skillName(o)}</button>}</span>)}</li>
    ))}</ul></div>
  )
  return (
    <section className="fit">
      <h3>You have {have} of the {plural(us.length, 'skill')} it asks for</h3>
      <p className={s !== null && isStrong(s) ? 'yes' : 'quiet'}>{s === null ? 'This posting names too few skills to judge the fit.' : verdict(s, oneSkillAway(us, known), job.minYears)}</p>
      <div className="fit-lists">{sheet('Must have', us.filter((u) => u.weight === 1))}{sheet('Nice to have, or mentioned', us.filter((u) => u.weight < 1))}</div>
      {have < us.length && <p className="quiet">Know one of these already? Tap it to fill it in.</p>}
    </section>
  )
}

function Detail({ id, focus }: { id: string; focus: boolean }) {
  const qc = useQueryClient()
  const { data: user } = useMe()
  const heading = useRef<HTMLHeadingElement>(null)
  const [left, setLeft] = useState(false)
  const { data: job, error, refetch } = useQuery({ queryKey: ['job', id], queryFn: () => api<JobDetail>(`/jobs/${id}`) })
  const guest = useAuth('guest')
  const track = useMutation({
    mutationFn: async (stage: Stage) => {
      // Tracking shouldn't start with a form. A guest account can be kept by registering later.
      if (!user) await guest.mutateAsync()
      return api('/applications', 'POST', { jobId: Number(id), stage })
    },
    onSuccess: async () => {
      // Signing in as a guest already started re-reading this job. That read may predate the save, and
      // invalidating alone would settle for it, so drop it first.
      await qc.cancelQueries({ queryKey: ['job', id] })
      await Promise.all([qc.invalidateQueries({ queryKey: ['job', id] }), qc.invalidateQueries({ queryKey: ['applications'] })])
    },
  })
  useEffect(() => { if (focus) heading.current?.focus({ preventScroll: true }) }, [job?.id, focus])
  if (error) return <ErrorNote error={error} retry={() => void refetch()} />
  if (!job) return <Loading what="job" />
  return (
    <article className="detail">
      <Link className="back" to={{ pathname: '/jobs', search: location.search }}>Back to results</Link>
      <h2 ref={heading} tabIndex={-1}>{job.title}</h2>
      <p className="where"><strong>{job.company}</strong>, {job.location}{job.remote && ' or remote'}</p>
      <p className="job-facts"><span>{years(job)}</span><span>Posted {ago(job.postedAt)}</span></p>
      {job.closedAt && <p className="error">This job has closed.</p>}
      <div className="actions stick">
        {!job.closedAt && <a className="button" href={job.url} target="_blank" rel="noopener noreferrer" onClick={() => setLeft(true)}>Apply at {job.company}</a>}
        {job.application ? <Link className="button plain" to="/tracker">In your tracker</Link> : <button className="button plain" disabled={track.isPending} onClick={() => track.mutate('saved')}>Save for later</button>}
      </div>
      {left && !job.application && <div className="asked" role="status"><p>Did you apply?</p><div className="actions"><button className="button" disabled={track.isPending} onClick={() => track.mutate('applied')}>Yes, track it</button><button className="button plain" onClick={() => setLeft(false)}>Not yet</button></div></div>}
      <ErrorNote error={track.error} />
      <Asks job={job} />
      <div className="description">{job.description.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>
    </article>
  )
}

export default function Jobs() {
  const { id } = useParams()
  const wide = useWide()
  const [params, setParams] = useSearchParams()
  const { data: overview } = useOverview()
  const { data: user, isPending } = useMe()
  const { skills } = useSkills()
  const known = useMemo(() => closure(skills), [skills])
  const search = new URLSearchParams(params)
  if (!user && skills.length) search.set('skills', skills.join())
  const { data, error, refetch, isPlaceholderData } = useQuery({
    queryKey: ['jobs', search.toString(), user?.skills], enabled: !isPending, placeholderData: keepPreviousData,
    queryFn: () => api<{ total: number; page: number; pages: number; jobs: Job[] }>(`/jobs?${search}`),
  })
  const set = (key: string, value: string) => setParams((p) => { const n = new URLSearchParams(p); if (value) n.set(key, value); else n.delete(key); if (key !== 'page') n.delete('page'); return n }, { replace: key === 'q' })
  const select = (key: string, label: string, any: string, options: [string, string][]) => (
    <label>{label}<select value={params.get(key) ?? ''} onChange={(e) => set(key, e.target.value)}><option value="">{any}</option>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
  )
  const skill = params.get('skill')
  const page = data?.page ?? 1
  // With room for two panes, an empty one is wasted: open the first result.
  const open = id ?? (wide ? data?.jobs[0] && String(data.jobs[0].id) : undefined)
  const hidden = ['city', 'company', 'sort', 'remote'].filter((k) => params.get(k)).length
  const turn = (to: number) => { set('page', String(to)); scrollTo(0, 0) }
  return (
    <div className={id ? 'jobs open' : 'jobs'}>
      {id && !wide && <h1 className="sr">Jobs</h1>}
      <section className="results">
        <h1>Jobs</h1>
        <search className="filters">
          <label className="wide">Search<input type="search" value={params.get('q') ?? ''} placeholder="Title, company or skill" onChange={(e) => set('q', e.target.value)} /></label>
          {select('level', 'Experience', 'Any', [['early', 'Up to 3 years, or not stated'], ...Object.entries(LEVELS)])}
          {select('family', 'Role', 'Any role', Object.entries(FAMILIES))}
          <details className="wide" open={hidden > 0 || undefined}><summary>More filters{hidden > 0 && ` (${hidden} on)`}</summary><div className="filters">
            {select('city', 'City', 'All of India', overview?.cities.map((c) => [c.city, `${c.city} (${c.jobs})`]) ?? [])}
            {select('company', 'Company', 'Any company', overview?.companyList.map((c) => [c.slug, `${c.name} (${c.jobs})`]) ?? [])}
            {select('sort', 'Order', skills.length ? 'Best fit' : 'Newest', skills.length ? [['new', 'Newest']] : [])}
            <label className="check"><input type="checkbox" checked={params.get('remote') === 'true'} onChange={(e) => set('remote', e.target.checked ? 'true' : '')} />Remote only</label>
          </div></details>
        </search>
        {skill && SKILL_BY_SLUG.has(skill) && <p><span className="chip">Asks for {skillName(skill)}<button aria-label="Remove skill filter" onClick={() => set('skill', '')}>×</button></span></p>}
        <ErrorNote error={error} retry={() => void refetch()} />
        {!data && !error && <Loading what="jobs" />}
        {data && <p className="quiet" role="status">{plural(data.total, 'open job')}{skills.length ? params.get('sort') !== 'new' && ', best fit first' : <>. <Link to="/">Add your skills</Link> to see which fit.</>}</p>}
        {data?.total === 0 && <Empty title="No open jobs fit those filters"><button className="button" onClick={() => setParams({})}>Clear filters</button></Empty>}
        <h2 className="sr">Results</h2>
        <ul className="job-list" aria-busy={isPlaceholderData}>
          {data?.jobs.map((j) => <JobRow key={j.id} job={j} score={j.score} away={j.score === null ? null : oneSkillAway(units(j.skills), known)} to={{ pathname: `/jobs/${j.id}`, search: params.toString() }} current={String(j.id) === open} />)}
        </ul>
        {data && data.pages > 1 && (
          <nav className="pages" aria-label="Pages">
            <button className="button plain" disabled={page <= 1} onClick={() => turn(page - 1)}>Previous</button>
            <span>Page {page} of {data.pages}</span>
            <button className="button plain" disabled={page >= data.pages} onClick={() => turn(page + 1)}>Next</button>
          </nav>
        )}
      </section>
      <section className="pane" aria-label="Job details" tabIndex={wide ? 0 : undefined}>{open && <Detail key={open} id={open} focus={Boolean(id)} />}</section>
    </div>
  )
}
