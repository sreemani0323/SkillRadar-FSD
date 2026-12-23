import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { closure, FAMILIES, LEVELS, skillName } from '../../../shared/taxonomy'
import { api, percent, plural, useSkills } from '../api'
import { Bubble, ErrorNote, Loading } from '../ui'

interface Market {
  jobs: number
  skills: { slug: string; jobs: number; required: number }[]
  pairs: { a: string; b: string; jobs: number; lift: number }[]
  months: { month: string; total: number; slug: string; jobs: number }[]
}
const monthName = (m: string) => new Date(`${m}-15`).toLocaleDateString('en-IN', { month: 'short' })

function Trend({ name, points, max }: { name: string; points: { month: string; share: number; jobs: number; total: number }[]; max: number }) {
  const x = (i: number) => 8 + (i * 184) / Math.max(1, points.length - 1)
  const y = (v: number) => 62 - (v / max) * 52
  const end = points.at(-1)!
  return (
    <figure className="trend">
      <figcaption>{name} <strong>{percent(end.share)}</strong></figcaption>
      <svg viewBox="0 0 200 80" role="img" aria-label={`${name}: ${points.map((p) => `${monthName(p.month)} ${percent(p.share)}`).join(', ')}`}>
        <line x1="8" x2="192" y1="62" y2="62" className="axis" />
        <polyline points={points.map((p, i) => `${x(i)},${y(p.share)}`).join(' ')} />
        {points.map((p, i) => <g key={p.month} className="point"><circle cx={x(i)} cy={y(p.share)} r="4" /><rect x={x(i) - 16} y="0" width="32" height="80"><title>{`${monthName(p.month)}: ${percent(p.share)} (${p.jobs} of ${p.total} postings)`}</title></rect></g>)}
        <text x="8" y="77">{monthName(points[0]!.month)}</text><text x="192" y="77" textAnchor="end">{monthName(end.month)}</text>
      </svg>
    </figure>
  )
}

export default function Market() {
  const [family, setFamily] = useState('')
  const [level, setLevel] = useState('')
  const [all, setAll] = useState(false)
  const { skills: mine } = useSkills()
  const known = closure(mine)
  const { data, error, refetch } = useQuery({ queryKey: ['market', family, level], placeholderData: keepPreviousData, staleTime: 300_000, queryFn: () => api<Market>(`/market?${new URLSearchParams({ ...(family && { family }), ...(level && { level }) })}`) })
  // A share of a handful of postings is noise, so thin months are left out.
  const months = data ? [...new Map(data.months.map((m) => [m.month, m.total]))].filter(([, total]) => total >= 15) : []
  const trends = data?.skills.slice(0, 6).map((s) => ({ slug: s.slug, points: months.map(([month, total]) => { const jobs = data.months.find((m) => m.month === month && m.slug === s.slug)?.jobs ?? 0; return { month, total, jobs, share: jobs / total } }) })) ?? []
  const max = Math.max(0.01, ...trends.flatMap((t) => t.points.map((p) => p.share)))
  const top = data?.skills.slice(0, 10) ?? []
  return (
    <>
      <h1>What employers ask for</h1>
      <p className="lead">Out of every 10 open jobs, how many ask for each skill.</p>
      <div className="filters">
        <label>Role<select value={family} onChange={(e) => setFamily(e.target.value)}><option value="">Any role</option>{Object.entries(FAMILIES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        <label>Experience<select value={level} onChange={(e) => setLevel(e.target.value)}><option value="">Any</option>{Object.entries(LEVELS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
      </div>
      <ErrorNote error={error} retry={() => void refetch()} />
      {!data && !error && <Loading what="skill demand" />}
      {data?.jobs === 0 && <p>No open jobs fit those choices right now.</p>}
      {data && data.jobs > 0 && (
        <>
          <section>
            <h2>Most requested in {plural(data.jobs, 'open job')}</h2>
            <p>{known.size ? <>You have <strong>{top.filter((s) => known.has(s.slug)).length} of the top {top.length}</strong>. Yours are in blue.</> : <><Link to="/">Add your skills</Link> to see which of these you already have.</>}</p>
            <table className="demand">
              <thead className="sr"><tr><th>Skill</th><th>Share of jobs</th></tr></thead>
              <tbody>{data.skills.slice(0, all ? undefined : 12).map((s) => {
                const share = s.jobs / data.jobs
                return (
                  <tr key={s.slug} className={known.has(s.slug) ? 'mine' : ''} title={`${s.jobs} jobs: ${s.required} must-have, ${s.jobs - s.required} nice to have`}>
                    <th scope="row"><Link to={`/jobs?skill=${s.slug}${family && `&family=${family}`}${level && `&level=${level}`}`}>{skillName(s.slug)}</Link>{known.has(s.slug) && <span className="sr"> (you have this)</span>}</th>
                    <td><span className="ten" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <Bubble key={i} value={share * 10 - i} />)}</span><span className="value">{percent(share)}</span></td>
                  </tr>
                )
              })}</tbody>
            </table>
            {!all && data.skills.length > 12 && <button className="button plain" onClick={() => setAll(true)}>Show {data.skills.length - 12} more</button>}
          </section>
          {months.length >= 2 && (
            <section>
              <h2>Share of postings by month</h2>
              <p className="quiet">Grouped by the month a job was posted. Jobs that closed before SkillRadar began tracking aren’t counted, so earlier months lean towards roles that stay open longer.</p>
              <div className="trends">{trends.map((t) => <Trend key={t.slug} name={skillName(t.slug)} points={t.points} max={max} />)}</div>
            </section>
          )}
          {data.pairs.length > 0 && (
            <section>
              <h2>Skills asked for together</h2>
              <p className="quiet">Learn one of these and the other is a natural next step. Employers pair them far more often than chance.</p>
              <ul className="pairs">{data.pairs.slice(0, 9).map((p) => <li key={p.a + p.b}><strong>{skillName(p.a)}</strong> and <strong>{skillName(p.b)}</strong><span className="quiet">{p.lift} times as often as chance, in {plural(p.jobs, 'job')}</span></li>)}</ul>
            </section>
          )}
        </>
      )}
    </>
  )
}
