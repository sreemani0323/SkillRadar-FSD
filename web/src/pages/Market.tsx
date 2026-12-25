import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { EARLY_LABEL, matcher, type JobFilters } from '../../../shared/filter'
import { closure, FAMILIES, LEVELS, skillName, type Family } from '../../../shared/taxonomy'
import { percent, plural, usePageTitle, useSkills } from '../api'
import { useCatalog } from '../catalog'
import { Bubble, ErrorNote, Loading } from '../ui'

export default function Market() {
  usePageTitle('What employers ask for')
  const [family, setFamily] = useState<Family | ''>('')
  const [level, setLevel] = useState<NonNullable<JobFilters['level']> | ''>('early')
  const [all, setAll] = useState(false)
  const { skills: mine } = useSkills()
  const known = useMemo(() => closure(mine), [mine])
  const { data, error, refetch } = useCatalog()
  const market = useMemo(() => {
    const jobs = data?.jobs.filter(matcher({ ...(family ? { family } : {}), ...(level ? { level } : {}) })) ?? []
    const n = new Map<string, { jobs: number; required: number }>()
    for (const j of jobs) for (const [slug, required] of j.skills) { const c = n.get(slug) ?? { jobs: 0, required: 0 }; c.jobs++; c.required += required; n.set(slug, c) }
    return { jobs: jobs.length, skills: [...n].map(([slug, c]) => ({ slug, ...c })).sort((a, b) => b.jobs - a.jobs || a.slug.localeCompare(b.slug)).slice(0, 30) }
  }, [data, family, level])
  const top = market.skills.slice(0, 10)
  return (
    <>
      <h1>What employers ask for</h1>
      <p className="lead">Out of every 10 open jobs, how many ask for each skill.</p>
      <div className="filters">
        <label>Role<select value={family} onChange={(e) => setFamily(e.target.value as Family | '')}><option value="">Any role</option>{Object.entries(FAMILIES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        <label>Experience<select value={level} onChange={(e) => setLevel(e.target.value as typeof level)}><option value="early">{EARLY_LABEL}</option><option value="">Any</option>{Object.entries(LEVELS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
      </div>
      <ErrorNote error={error} retry={() => void refetch()} />
      {!data && !error && <Loading what="skill demand" />}
      {data && market.jobs === 0 && <p>No open jobs fit those choices right now.</p>}
      {market.jobs > 0 && (
        <section>
          <h2>Most requested in {plural(market.jobs, 'open job')}</h2>
          <p>{market.jobs < 20 && 'That’s too few jobs to read much into. '}{known.size ? <>You have <strong>{top.filter((s) => known.has(s.slug)).length} of the top {top.length}</strong>. Yours are in blue.</> : <><Link to="/">Add your skills</Link> to see which of these you already have.</>}</p>
          <table className="demand">
            <thead className="sr"><tr><th>Skill</th><th>Share of jobs</th></tr></thead>
            <tbody>{market.skills.slice(0, all ? undefined : 12).map((s) => {
              const share = s.jobs / market.jobs
              return (
                <tr key={s.slug} className={known.has(s.slug) ? 'mine' : ''} title={`${s.jobs} jobs: ${s.required} must-have, ${s.jobs - s.required} nice to have`}>
                  <th scope="row"><Link to={`/jobs?skill=${s.slug}${family && `&family=${family}`}${level && `&level=${level}`}`}>{skillName(s.slug)}</Link>{known.has(s.slug) && <span className="sr"> (you have this)</span>}</th>
                  <td><span className="ten" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <Bubble key={i} value={share * 10 - i} />)}</span><span className="value">{percent(share)}</span></td>
                </tr>
              )
            })}</tbody>
          </table>
          {!all && market.skills.length > 12 && <button className="button plain" onClick={() => setAll(true)}>Show {market.skills.length - 12} more</button>}
        </section>
      )}
    </>
  )
}
