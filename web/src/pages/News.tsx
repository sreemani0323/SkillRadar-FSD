import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { closure, skillName } from '../../../shared/taxonomy'
import { ago, api, plural, useSkills } from '../api'
import { ErrorNote, Loading } from '../ui'

interface Story { id: string; title: string; url: string; points: number; comments: number; skills: string[]; postedAt: string }

export default function News() {
  const { skills } = useSkills()
  const [mineOnly, setMineOnly] = useState(false)
  const { data, error, refetch } = useQuery({ queryKey: ['news'], queryFn: () => api<{ news: Story[] }>('/news').then((r) => r.news), staleTime: 300_000 })
  const known = closure(skills)
  const shown = data?.filter((s) => !mineOnly || s.skills.some((k) => known.has(k)))
  return (
    <>
      <h1>News about these skills</h1>
      <p className="lead">Popular Hacker News stories from the last month whose headline mentions a skill SkillRadar tracks.</p>
      {skills.length > 0 && <label className="check"><input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />Only skills I have</label>}
      <ErrorNote error={error} retry={() => void refetch()} />
      {!data && !error && <Loading what="stories" />}
      {shown?.length === 0 && <p>No stories to show right now.</p>}
      <ul className="stories">{shown?.map((s) => (
        <li key={s.id}><h2><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a></h2>
          <p className="quiet">{new URL(s.url).hostname.replace(/^www\./, '')}, {ago(s.postedAt)}. About {s.skills.map(skillName).join(', ')}. <a href={`https://news.ycombinator.com/item?id=${s.id}`} target="_blank" rel="noopener noreferrer">{plural(s.comments, 'comment')}</a></p></li>
      ))}</ul>
    </>
  )
}
