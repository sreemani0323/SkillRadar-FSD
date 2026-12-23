import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { FAMILIES, skillName, type Family } from '../../../shared/taxonomy'
import type { Plan } from '../../../shared/match'
import { api, plural, useOverview, useSkills } from '../api'
import { ErrorNote, Loading, SkillPicker } from '../ui'

const EXAMPLE = ['python', 'sql', 'git']
const EFFORT = { 1: 'Days to learn', 2: 'Weeks to learn', 3: 'Months to learn' } as const

function Route({ plan, onKnow }: { plan: Plan; onKnow: (slug: string) => void }) {
  // The line's thickness is the number of strong matches at that point, so it widens as jobs open up.
  const most = Math.max(1, plan.steps.at(-1)?.strongMatches ?? plan.strongNow)
  const width = (n: number) => `${6 + 20 * (n / most)}px`
  return (
    <ol className="route" key={plan.steps.map((s) => s.slug).join()}>
      <li className="stop start" style={{ '--out': width(plan.strongNow) } as CSSProperties}>
        <div className="stop-text"><h3>You today</h3><p className="reach">{plural(plan.strongNow, 'strong match', 'strong matches')}</p></div>
      </li>
      {plan.steps.map((s, i) => (
        <li className="stop" key={s.slug} style={{ '--in': width(i ? plan.steps[i - 1]!.strongMatches : plan.strongNow), '--out': width(s.strongMatches), '--i': i + 1 } as CSSProperties}>
          <div className="stop-text">
            <h3><Link to={`/jobs?skill=${s.slug}`}>{skillName(s.slug)}</Link></h3>
            <p className="reach">{s.strongMatches}{s.gained > 0 && <span className="gain"> (+{s.gained})</span>}</p>
            <p className="quiet">{EFFORT[s.effort]}<br />In {plural(s.mentions, 'posting')}{s.buildsOn.length > 0 && <><br />Builds on {s.buildsOn.map(skillName).join(' and ')}</>}</p>
            <button className="link" onClick={() => onKnow(s.slug)}>I know this</button>
          </div>
        </li>
      ))}
    </ol>
  )
}

export default function Planner() {
  const { skills, setSkills, ready, error: saveError } = useSkills()
  const [family, setFamily] = useState<Family | ''>('')
  const [early, setEarly] = useState(true)
  const { data: overview } = useOverview()
  const example = skills.length === 0
  const mine = example ? EXAMPLE : skills
  const { data: plan, error, refetch, isFetching } = useQuery({
    queryKey: ['plan', mine, family, early], enabled: ready, placeholderData: keepPreviousData, staleTime: 300_000,
    queryFn: () => api<Plan>('/plan', 'POST', { skills: mine, early, ...(family ? { family } : {}) }),
  })
  const last = plan?.steps.at(-1)
  return (
    <>
      <section className="intro">
        <h1>Which skill should you learn next?</h1>
        <p>{overview ? `SkillRadar reads ${plural(overview.jobs, 'open tech job')} in India, straight from ${overview.companies} companies’ own job boards,` : 'SkillRadar reads open tech jobs in India'} and works out the order that opens up the most of them.</p>
      </section>
      <section className="inputs">
        <SkillPicker value={skills} onChange={setSkills} resume />
        <div className="choices">
          <label>Kind of role<select value={family} onChange={(e) => setFamily(e.target.value as Family | '')}><option value="">Any tech role</option>{overview?.families.map((f) => <option key={f.family} value={f.family}>{FAMILIES[f.family]} ({f.jobs})</option>)}</select></label>
          <label className="check"><input type="checkbox" checked={early} onChange={(e) => setEarly(e.target.checked)} />Only early-career jobs (up to 3 years, or not stated)</label>
        </div>
        <ErrorNote error={saveError} />
      </section>
      <section className="plan" aria-busy={isFetching} aria-live="polite">
        <h2>{example ? 'An example, starting from Python, SQL and Git' : last ? `From ${plan!.strongNow} to ${plural(last.strongMatches, 'strong match', 'strong matches')} in ${plural(plan!.steps.length, 'skill')}` : 'Your route'}</h2>
        {example && <p className="quiet">Add your own skills above to replace it.</p>}
        <ErrorNote error={error} retry={() => void refetch()} />
        {!plan && !error && <Loading what="your route" />}
        {plan && plan.jobs === 0 && <p>No open jobs fit those choices right now. Pick another kind of role, or include senior jobs.</p>}
        {plan && plan.jobs > 0 && (
          <>
            <Route plan={plan} onKnow={(s) => setSkills([...skills, s])} />
            {!plan.steps.length && <p>You already cover what these {plural(plan.jobs, 'job')} ask for. Time to apply.</p>}
            <p className="after"><Link className="button" to={`/jobs?${new URLSearchParams({ ...(early && { level: 'early' }), ...(family && { family }) })}`}>See jobs by match</Link></p>
            <details>
              <summary>How this is worked out</summary>
              <p>A strong match means you cover at least 60% of what a posting asks for. Must-haves count fully and nice-to-haves about a third. “Java, Python or Go” counts as one requirement that any of the three satisfies, and knowing Spring Boot implies Java. Postings that name fewer than three skills are left out, because they say too little to judge.</p>
              <p>Each stop is the skill that raises coverage most across {plural(plan.jobs, 'posting')}, given every stop before it. Choosing this way is guaranteed to reach at least 63% of the best possible gain, and is usually much closer. Learning times are rough guesses for someone who can already program.</p>
              <p>Skills are read from posting text by rules, so expect some misses. It can’t judge how well you know something, or what isn’t written down.</p>
            </details>
          </>
        )}
      </section>
    </>
  )
}
