import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { EARLY_LABEL, isOld, matcher, unpack } from '../../../shared/filter'
import { LEARN } from '../../../shared/learn'
import { plan as makePlan, type Plan, type PlanStep } from '../../../shared/match'
import { closure, FAMILIES, skillName, type Family } from '../../../shared/taxonomy'
import { plural, useAlerts, usePageTitle, useSkills, useWatch } from '../api'
import { byFit, fitOf, lastVisit, useCatalog, type Fit } from '../catalog'
import { Field } from '../Field'
import { ErrorNote, JobRow, Loading, SkillPicker } from '../ui'

const EFFORT = { 1: 'days', 2: 'weeks', 3: 'months' } as const
const Learn = ({ slug, children }: { slug: string; children: string }) => LEARN[slug] ? <a href={LEARN[slug]} target="_blank" rel="noopener noreferrer">{children}</a> : null

function Next({ plan, trying, onTry, onKnow, scope }: { plan: Plan; trying: string | null; onTry: (slug: string | null) => void; onKnow: (slug: string) => void; scope: string }) {
  const [first, ...rest] = plan.steps
  if (!first) return <section className="next"><h2>Nothing left to add</h2><p>You already cover what these {plural(plan.jobs, 'job')} ask for. Time to apply.</p></section>
  const gain = (s: PlanStep) => s.gained > 0 ? `+${plural(s.gained, 'strong fit')}` : 'Moves you closer'
  return (
    <section className="next" aria-labelledby="next">
      <h2 id="next">Learn next: <mark>{skillName(first.slug)}</mark></h2>
      <p>{first.gained > 0 ? <>It would add <strong>{plural(first.gained, 'strong fit')}</strong>, taking you from {plan.strongNow} to {first.strongMatches}.</> : <>It won’t add a strong fit alone, but it moves you closer to more jobs than any other skill.</>} {plural(first.mentions, 'job')} here {first.mentions === 1 ? 'asks' : 'ask'} for it. If you already code, expect it to take a few {EFFORT[first.effort]}. <Learn slug={first.slug}>Start learning it free</Learn></p>
      <div className="actions">
        <button className="button" aria-pressed={trying === first.slug} onClick={() => onTry(trying === first.slug ? null : first.slug)}>{trying === first.slug ? 'Stop preview' : 'Preview it on the chart'}</button>
        <button className="button plain" onClick={() => onKnow(first.slug)}>I know this already</button>
      </div>
      {rest.length > 0 && (
        <>
          <h3>Then</h3>
          <ol className="path">{rest.map((s) => (
            <li key={s.slug}><Link to={`/jobs?skill=${s.slug}${scope}`}>{skillName(s.slug)}</Link><span>{gain(s)}</span><span className="quiet">{s.buildsOn.length > 0 ? `After ${s.buildsOn.map(skillName).join(' and ')}, a few ${EFFORT[s.effort]}` : `A few ${EFFORT[s.effort]}`}. <Learn slug={s.slug}>Learn it free</Learn></span></li>
          ))}</ol>
        </>
      )}
      <details>
        <summary>How this is worked out</summary>
        <p>A strong fit means you cover at least 60% of what a posting asks for. Must-haves count fully and nice-to-haves about a third. A skill in the job title is always a must-have. “Java, Python or Go” is one requirement that any of the three satisfies, and knowing Spring Boot implies Java. Postings that name fewer than three skills are left out, because they say too little to judge.</p>
        <p>These are the five skills that together raise your coverage most across {plural(plan.jobs, 'posting')}, reaching at least 63% of the best possible gain. They’re ordered by what pays back soonest for the effort. Learning times are rough guesses.</p>
        <p>Skills are read from posting text by rules, so expect some misses. It can’t judge how well you know something.</p>
      </details>
    </section>
  )
}

function Jobs({ title, fits, note, more, children }: { title: string; fits: Fit[]; note: string; more?: string; children?: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      {fits.length ? <ul className="job-list">{fits.slice(0, 5).map((f) => <JobRow key={f.job.id} job={f.job} score={f.score} away={f.away} to={`/jobs/${f.job.id}`} />)}</ul> : <p className="quiet">{note}</p>}
      {more && fits.length > 0 && <p className="after"><Link to={more}>See all jobs, best fit first</Link></p>}
      {children}
    </section>
  )
}

/** New postings are the reason to come back, so offer to do the checking. */
function Watch({ family, early }: { family: Family | ''; early: boolean }) {
  const watch = useWatch()
  const { data } = useAlerts()
  const filters = { fit: true as const, ...(early ? { level: 'early' as const } : {}), ...(family ? { family } : {}) }
  const on = watch.isSuccess || data?.alerts.some((a) => a.active && a.filters.fit && a.filters.level === filters.level && a.filters.family === filters.family)
  return (
    <div className="watch">
      {on ? <p role="status">You’re watching for new strong fits. <Link to="/alerts">See your alerts</Link></p>
        : <button className="button plain" disabled={watch.isPending} onClick={() => watch.mutate({ name: `New strong fits${family ? ` in ${FAMILIES[family]}` : ''}`, filters })}>Watch for new strong fits</button>}
      <ErrorNote error={watch.error} />
    </div>
  )
}

export default function Planner() {
  usePageTitle()
  const { skills, setSkills, error: saveError } = useSkills()
  const [family, setFamily] = useState<Family | ''>('')
  const [early, setEarly] = useState(true)
  const [trying, setTrying] = useState<string | null>(null)
  const catalog = useCatalog()
  const all = catalog.data
  // The tapped skill fills in at once; the chart and lists follow in the next frame, and give way to another tap.
  const settled = useDeferredValue(skills)
  const known = useMemo(() => closure(settled), [settled])
  const scoped = useMemo(() => {
    const test = matcher({ ...(family ? { family } : {}), ...(early ? { level: 'early' } : {}) })
    return all?.jobs.filter((j) => j.judged && test(j)) ?? []
  }, [all, family, early])
  const fits = useMemo(() => scoped.map((j) => fitOf(j, known)), [scoped, known])
  const preview = useMemo(() => { if (!trying || known.has(trying)) return null; const then = new Set(known).add(trying); return { slug: trying, fits: scoped.map((j) => fitOf(j, then)) } }, [scoped, known, trying])
  const best = useMemo(() => [...fits].sort(byFit), [fits])
  const strong = best.filter((f) => f.strong)
  const near = best.filter((f) => f.away)
  const old = strong.filter((f) => isOld(f.job)).length
  const started = skills.length > 0
  const plan = useMemo(() => started && all ? makePlan(scoped.map((j) => unpack(j.skills)), settled) : null, [started, all, scoped, settled])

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
          <p className="lead">Tap what you know. We check it against {all ? plural(all.jobs.length, 'open job') : 'open tech jobs'} in India{all && `, from ${all.companies.length} companies’ own job boards`}. No sign-up.</p>
          <SkillPicker value={skills} onChange={(s) => { setTrying(null); setSkills(s) }} />
          <ErrorNote error={saveError} />
        </section>
        <section className="answer" ref={result} aria-label="Your fit">
          <div className="answer-head">
            <h2 aria-live="polite">{headline}</h2>
            {old > 0 && !preview && <p>{old === strong.length ? old === 1 ? 'It was' : 'All were' : old === 1 ? '1 was' : `${old} were`} posted over 3 months ago and may be filled.</p>}
            {fresh > 0 && <p>{plural(fresh, 'strong fit')} posted since your last visit.</p>}
          </div>
          <ErrorNote error={catalog.error} retry={() => void catalog.refetch()} />
          {catalog.isPending && <Loading what="open jobs" />}
          <Field fits={fits} trying={preview} />
          <div className="scope">
            <label>Role<select value={family} onChange={(e) => setFamily(e.target.value as Family | '')}><option value="">Any tech role</option>{all?.families.map(([f]) => <option key={f} value={f}>{FAMILIES[f as Family]}</option>)}</select></label>
            <label>Experience<select value={early ? 'early' : 'all'} onChange={(e) => setEarly(e.target.value === 'early')}><option value="early">{EARLY_LABEL}</option><option value="all">Any</option></select></label>
          </div>
        </section>
      </div>
      <p className="elsewhere">Found a job somewhere else, like LinkedIn, Naukri or a campus notice? <Link to="/check">Check it against your skills</Link></p>
      {started && all && (
        <div className="follow">
          <div>
            {plan && plan.jobs > 0 && <Next plan={plan} trying={trying} scope={scope} onKnow={(s) => { setTrying(null); setSkills([...skills, s]) }} onTry={(s) => { setTrying(s); if (s) scrollToResult() }} />}
            {plan?.jobs === 0 && <p>No open jobs fit those choices right now. Pick another role, or any experience.</p>}
          </div>
          <div className="lists">
            <Jobs title="Strong fits" fits={strong} note="None yet. The jobs below are the closest." more={`/jobs?${scope.slice(1)}`}><Watch key={`${family}${early}`} family={family} early={early} /></Jobs>
            <Jobs title="1 skill away" fits={near} note={strong.length ? 'Nothing is exactly one skill away right now.' : 'Add a few more skills to see what’s close.'} />
          </div>
        </div>
      )}
      {started && !seen && <button className="peek" onClick={scrollToResult}>{headline}<span>See them</span></button>}
    </>
  )
}
