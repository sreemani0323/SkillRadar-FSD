import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { Plan, PlanStep } from '../../../shared/match'
import { closure, FAMILIES, skillName, type Family } from '../../../shared/taxonomy'
import { api, plural, useOverview, useSkills } from '../api'
import { Field } from '../Field'
import { fitAll, inScope, lastVisit, usePool, type Fit } from '../fit'
import { ErrorNote, JobRow, Loading, SkillPicker } from '../ui'

const EFFORT = { 1: 'days', 2: 'weeks', 3: 'months' } as const

function Next({ plan, trying, onTry, onKnow, scope }: { plan: Plan; trying: string | null; onTry: (slug: string | null) => void; onKnow: (slug: string) => void; scope: string }) {
  const [first, ...rest] = plan.steps
  if (!first) return <section className="next"><h2>Nothing left to add</h2><p>You already cover what these {plural(plan.jobs, 'job')} ask for. Time to apply.</p></section>
  const gain = (s: PlanStep) => s.gained > 0 ? `+${plural(s.gained, 'strong fit')}` : 'Moves you closer'
  return (
    <section className="next" aria-labelledby="next">
      <h2 id="next">Learn next: <mark>{skillName(first.slug)}</mark></h2>
      <p>{first.gained > 0 ? <>It would add <strong>{plural(first.gained, 'strong fit')}</strong>, taking you from {plan.strongNow} to {first.strongMatches}.</> : <>It won’t add a strong fit alone, but it moves you closer to more jobs than any other skill.</>} {plural(first.mentions, 'job')} here {first.mentions === 1 ? 'asks' : 'ask'} for it. If you already code, expect it to take a few {EFFORT[first.effort]}.</p>
      <div className="actions">
        <button className="button" aria-pressed={trying === first.slug} onClick={() => onTry(trying === first.slug ? null : first.slug)}>{trying === first.slug ? 'Stop preview' : 'Preview it on the chart'}</button>
        <button className="button plain" onClick={() => onKnow(first.slug)}>I know this already</button>
      </div>
      {rest.length > 0 && (
        <>
          <h3>Then</h3>
          <ol className="path">{rest.map((s) => (
            <li key={s.slug}><Link to={`/jobs?skill=${s.slug}${scope}`}>{skillName(s.slug)}</Link><span>{gain(s)}</span><span className="quiet">{s.buildsOn.length > 0 ? `After ${s.buildsOn.map(skillName).join(' and ')}, a few ${EFFORT[s.effort]}` : `A few ${EFFORT[s.effort]}`}</span></li>
          ))}</ol>
        </>
      )}
      <details>
        <summary>How this is worked out</summary>
        <p>A strong fit means you cover at least 60% of what a posting asks for. Must-haves count fully and nice-to-haves about a third. “Java, Python or Go” is one requirement that any of the three satisfies, and knowing Spring Boot implies Java. Postings that name fewer than three skills are left out, because they say too little to judge.</p>
        <p>Each step is the skill that raises coverage most across {plural(plan.jobs, 'posting')}, given the steps before it. Choosing this way always reaches at least 63% of the best possible gain. Learning times are rough guesses.</p>
        <p>Skills are read from posting text by rules, so expect some misses. It can’t judge how well you know something.</p>
      </details>
    </section>
  )
}

function Jobs({ title, fits, note, more }: { title: string; fits: Fit[]; note: string; more?: string }) {
  return (
    <section>
      <h2>{title}</h2>
      {fits.length ? <ul className="job-list">{fits.slice(0, 5).map((f) => <JobRow key={f.job.id} job={f.job} score={f.score} away={f.away} to={`/jobs/${f.job.id}`} />)}</ul> : <p className="quiet">{note}</p>}
      {more && fits.length > 0 && <p className="after"><Link to={more}>See all jobs, best fit first</Link></p>}
    </section>
  )
}

export default function Planner() {
  const { skills, setSkills, ready, error: saveError } = useSkills()
  const [family, setFamily] = useState<Family | ''>('')
  const [early, setEarly] = useState(true)
  const [trying, setTrying] = useState<string | null>(null)
  const { data: overview } = useOverview()
  const pool = usePool()
  const known = useMemo(() => closure(skills), [skills])
  const scoped = useMemo(() => inScope(pool.data ?? [], family, early), [pool.data, family, early])
  const fits = useMemo(() => fitAll(scoped, known), [scoped, known])
  const preview = useMemo(() => trying && !known.has(trying) ? { slug: trying, fits: fitAll(scoped, new Set(known).add(trying)) } : null, [scoped, known, trying])
  const best = useMemo(() => [...fits].sort((a, b) => b.score - a.score || b.job.postedAt.localeCompare(a.job.postedAt)), [fits])
  const strong = best.filter((f) => f.strong)
  const near = best.filter((f) => f.away)
  const started = skills.length > 0

  const settled = useDeferredValue(skills)
  const { data: plan, error, refetch, isFetching } = useQuery({
    queryKey: ['plan', settled, family, early], enabled: ready && started, placeholderData: keepPreviousData, staleTime: 300_000,
    queryFn: () => api<Plan>('/plan', 'POST', { skills: settled, early, ...(family ? { family } : {}) }),
  })

  // On a phone the answer sits below the skills, so a short version follows along until it's on screen.
  const result = useRef<HTMLElement>(null)
  const [seen, setSeen] = useState(true)
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => setSeen(e!.isIntersecting || e!.boundingClientRect.top < 0), { rootMargin: '0px 0px -120px' })
    watch.observe(result.current!)
    return () => watch.disconnect()
  }, [])
  const scrollToResult = () => result.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })

  const count = preview ? preview.fits.filter((f) => f.strong).length : strong.length
  const headline = !started ? `${scoped.length ? plural(scoped.length, 'open job') : 'Open jobs'}, none filled in yet`
    : count ? `${plural(count, 'job')} ${preview ? `would fit with ${skillName(preview.slug)}` : `${count === 1 ? 'fits' : 'fit'} your skills`}`
    : near.length ? `${plural(near.length, 'job')} ${near.length === 1 ? 'is' : 'are'} 1 skill away` : 'Keep going, add what else you know'
  const fresh = lastVisit ? strong.filter((f) => new Date(f.job.postedAt) > lastVisit!).length : 0
  const scope = `${early ? '&level=early' : ''}${family ? `&family=${family}` : ''}`
  return (
    <>
      <div className="home">
        <section className="ask">
          <h1>Which tech jobs fit you today?</h1>
          <p className="lead">Tap what you know. We check it against {overview ? plural(overview.jobs, 'open job') : 'open tech jobs'} in India{overview && `, from ${overview.companies} companies’ own job boards`}.</p>
          <SkillPicker value={skills} onChange={(s) => { setTrying(null); setSkills(s) }} />
          <ErrorNote error={saveError} />
        </section>
        <section className="answer" ref={result} aria-label="Your fit">
          <div className="answer-head">
            <h2 aria-live="polite">{headline}</h2>
            {fresh > 0 && <p>{plural(fresh, 'strong fit')} posted since your last visit.</p>}
          </div>
          <ErrorNote error={pool.error} retry={() => void pool.refetch()} />
          {pool.isPending && <Loading what="open jobs" />}
          <Field fits={fits} trying={preview} />
          <div className="scope">
            <label>Role<select value={family} onChange={(e) => setFamily(e.target.value as Family | '')}><option value="">Any tech role</option>{overview?.families.map((f) => <option key={f.family} value={f.family}>{FAMILIES[f.family]}</option>)}</select></label>
            <label>Experience<select value={early ? 'early' : 'all'} onChange={(e) => setEarly(e.target.value === 'early')}><option value="early">Up to 3 years, or not stated</option><option value="all">Any</option></select></label>
          </div>
        </section>
      </div>
      {started && (
        <div className="follow">
          <div aria-busy={isFetching}>
            <ErrorNote error={error} retry={() => void refetch()} />
            {!plan && !error && <Loading what="your next skill" />}
            {plan && plan.jobs > 0 && <Next plan={plan} trying={trying} scope={scope} onKnow={(s) => { setTrying(null); setSkills([...skills, s]) }} onTry={(s) => { setTrying(s); if (s) scrollToResult() }} />}
            {plan?.jobs === 0 && <p>No open jobs fit those choices right now. Pick another role, or any experience.</p>}
          </div>
          <div className="lists">
            <Jobs title="Strong fits" fits={strong} note="None yet. The jobs below are the closest." more={`/jobs?${scope.slice(1)}`} />
            <Jobs title="1 skill away" fits={near} note={strong.length ? 'Nothing is exactly one skill away right now.' : 'Add a few more skills to see what’s close.'} />
          </div>
        </div>
      )}
      {started && !seen && <button className="peek" onClick={scrollToResult}>{headline}<span>See them</span></button>}
    </>
  )
}
