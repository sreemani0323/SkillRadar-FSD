import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { explain, judgeable, TARGET } from '../../../shared/match'
import { FAMILIES, LEVELS, SKILL_BY_SLUG, skillName } from '../../../shared/taxonomy'
import { ago, api, percent, plural, useAuth, useMe, useOverview, useSkills, type Job, type JobDetail } from '../api'
import { Empty, ErrorNote, Loading } from '../ui'

const years = (j: Job) => j.minYears === null ? 'Experience not stated' : j.maxYears ? `${j.minYears}–${j.maxYears} years` : j.minYears === 0 ? 'No experience needed' : `${j.minYears}+ years`
const list = (groups: string[][]) => groups.map((g) => <li key={g.join()}>{g.map(skillName).join(' or ')}</li>)

function Match({ score }: { score: number | null }) {
  if (score === null) return null
  return <span className={score >= TARGET ? 'match strong' : 'match'}><span className="match-bar" aria-hidden="true"><span style={{ width: percent(score) }} /></span>{percent(score)} match</span>
}

function Detail({ id }: { id: string }) {
  const qc = useQueryClient()
  const { data: user } = useMe()
  const { skills } = useSkills()
  const heading = useRef<HTMLHeadingElement>(null)
  const { data: job, error, refetch } = useQuery({ queryKey: ['job', id], queryFn: () => api<JobDetail>(`/jobs/${id}`) })
  const guest = useAuth('guest')
  const track = useMutation({
    mutationFn: async () => {
      // Tracking shouldn't start with a form. A guest account can be kept by registering later.
      if (!user) await guest.mutateAsync()
      return api('/applications', 'POST', { jobId: Number(id) })
    },
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['job', id] }), qc.invalidateQueries({ queryKey: ['applications'] })]),
  })
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [job?.id])
  if (error) return <ErrorNote error={error} retry={() => void refetch()} />
  if (!job) return <Loading what="job" />
  const m = skills.length ? explain(job.skills, skills) : null
  return (
    <article className="detail">
      <Link className="back" to={{ pathname: '/jobs', search: location.search }}>Back to results</Link>
      <h2 ref={heading} tabIndex={-1}>{job.title}</h2>
      <p>{job.company}, {job.location}{job.remote && ' (remote possible)'}<br />{years(job)}. Posted {ago(job.postedAt)}.</p>
      {job.closedAt && <p className="error">This job has closed.</p>}
      <div className="actions">
        {!job.closedAt && <a className="button" href={job.url} target="_blank" rel="noopener noreferrer">Apply at {job.company}</a>}
        {job.application ? <Link className="button plain" to="/tracker">In your tracker</Link> : <button className="button plain" disabled={track.isPending} onClick={() => track.mutate()}>Track this job</button>}
      </div>
      <ErrorNote error={track.error} />
      {m && m.score !== null ? (
        <div className="fit">
          <h3>{judgeable(job.skills) ? `You cover ${percent(m.score)} of what it asks for` : 'This posting names too few skills to score'}</h3>
          <div className="fit-lists">
            {m.have.length > 0 && <div><h4 className="has">You have</h4><ul>{list(m.have)}</ul></div>}
            {m.missing.length > 0 && <div><h4 className="needs">Still needed</h4><ul>{list(m.missing)}</ul></div>}
            {m.missingPreferred.length > 0 && <div><h4>Nice to have</h4><ul>{list(m.missingPreferred)}</ul></div>}
          </div>
        </div>
      ) : <p><Link to="/">Add your skills</Link> to see how you match.</p>}
      <div className="description">{job.description.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>
    </article>
  )
}

export default function Jobs() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const { data: overview } = useOverview()
  const { data: user, isPending } = useMe()
  const { skills } = useSkills()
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
  return (
    <div className={id ? 'jobs open' : 'jobs'}>
      <section className="results">
        <h1>Jobs</h1>
        <search className="filters">
          <label className="wide">Search<input type="search" value={params.get('q') ?? ''} placeholder="Title, company or skill" onChange={(e) => set('q', e.target.value)} /></label>
          {select('family', 'Role', 'Any role', Object.entries(FAMILIES))}
          {select('level', 'Level', 'Any level', [['early', 'Up to 3 years, or not stated'], ...Object.entries(LEVELS)])}
          {select('city', 'City', 'All of India', overview?.cities.map((c) => [c.city, `${c.city} (${c.jobs})`]) ?? [])}
          {select('company', 'Company', 'Any company', overview?.companyList.map((c) => [c.slug, `${c.name} (${c.jobs})`]) ?? [])}
          {select('sort', 'Order', skills.length ? 'Best match' : 'Newest', skills.length ? [['new', 'Newest']] : [])}
          <label className="check"><input type="checkbox" checked={params.get('remote') === 'true'} onChange={(e) => set('remote', e.target.checked ? 'true' : '')} />Remote only</label>
        </search>
        {skill && SKILL_BY_SLUG.has(skill) && <p><span className="chip">Asks for {skillName(skill)}<button aria-label="Remove skill filter" onClick={() => set('skill', '')}>×</button></span></p>}
        <ErrorNote error={error} retry={() => void refetch()} />
        {!data && !error && <Loading what="jobs" />}
        {data && <p className="quiet" role="status">{plural(data.total, 'open job')}{!skills.length && <>. <Link to="/">Add your skills</Link> to sort by match.</>}</p>}
        {data?.total === 0 && <Empty title="No open jobs fit those filters"><button className="button" onClick={() => setParams({})}>Clear filters</button></Empty>}
        <ul className="job-list" aria-busy={isPlaceholderData}>
          {data?.jobs.map((j) => (
            <li key={j.id}><Link to={{ pathname: `/jobs/${j.id}`, search: params.toString() }} aria-current={String(j.id) === id ? 'true' : undefined}>
              <h2>{j.title}</h2>
              <p>{j.company}, {j.location}</p>
              <p className="job-meta"><span className="quiet">{years(j)}</span><Match score={j.score} /></p>
            </Link></li>
          ))}
        </ul>
        {data && data.pages > 1 && (
          <nav className="pages" aria-label="Pages">
            <button className="button plain" disabled={page <= 1} onClick={() => { set('page', String(page - 1)); scrollTo(0, 0) }}>Previous</button>
            <span>Page {page} of {data.pages}</span>
            <button className="button plain" disabled={page >= data.pages} onClick={() => { set('page', String(page + 1)); scrollTo(0, 0) }}>Next</button>
          </nav>
        )}
      </section>
      <section className="pane" aria-label="Job details">{id ? <Detail key={id} id={id} /> : <p className="quiet hint">Choose a job to see what it asks for and how you compare.</p>}</section>
    </div>
  )
}
