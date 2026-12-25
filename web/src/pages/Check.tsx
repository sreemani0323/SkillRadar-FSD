import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useDeferredValue, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { classifyLevel, extractJobSkills, extractYears } from '../../../shared/extract'
import { api, useAuth, useMe, usePageTitle, useSkills } from '../api'
import { Asks, ErrorNote, years } from '../ui'

/** The same reading the daily import does, on any posting, without it leaving the browser. */
export default function Check() {
  usePageTitle('Check any job')
  const qc = useQueryClient()
  const { data: user } = useMe()
  const { skills } = useSkills()
  const [text, setText] = useState(''), [title, setTitle] = useState(''), [company, setCompany] = useState('')
  const settled = useDeferredValue(text)
  const asked = useMemo(() => extractJobSkills(settled, company, title), [settled, company, title])
  const span = useMemo(() => extractYears(settled), [settled])
  const guest = useAuth('guest')
  const add = useMutation({
    mutationFn: async () => { if (!user) await guest.mutateAsync(); return api('/applications', 'POST', { title: title.trim(), company: company.trim(), stage: 'saved' }) },
    onSuccess: async () => { await qc.cancelQueries({ queryKey: ['applications'] }); await qc.invalidateQueries({ queryKey: ['applications'] }) },
  })
  const edit = (set: (v: string) => void) => (e: { target: { value: string } }) => { add.reset(); set(e.target.value) }
  const read = settled.trim().length > 0
  return (
    <>
      <h1>Check any job</h1>
      <p className="lead">Found one on LinkedIn, Naukri or a campus notice? Paste it here to see how much of it you cover.</p>
      <div className="two check-job">
        <div className="paste">
          <label>Job description<textarea rows={14} maxLength={30_000} value={text} onChange={edit(setText)} placeholder="Paste the whole posting, including the requirements" /></label>
          <p className="quiet">It’s read on this device and never uploaded.</p>
        </div>
        <section aria-labelledby="result">
          <h2 id="result" className="sr">Result</h2>
          {!read && <p className="quiet">Your result appears here as soon as you paste.</p>}
          {read && !asked.length && <p>No skills SkillRadar knows were found in that text. Make sure the requirements are included.</p>}
          {read && asked.length > 0 && (
            <>
              {span && <p>It asks for {years({ minYears: span.min, maxYears: span.max }).replace('No experience needed', 'no experience')}{span.min <= 2 && ' of experience, within reach for someone starting out'}.</p>}
              <Asks skills={asked} job={{ minYears: span?.min ?? null, level: classifyLevel(title, span?.min ?? null) }} />
              {!skills.length && <p><Link to="/">Fill in your skills</Link> once, and every job you paste is checked against them.</p>}
              <form className="stack" onSubmit={(e) => { e.preventDefault(); add.mutate() }}>
                <h2>Keep track of it</h2>
                <label>Job title<input value={title} onChange={edit(setTitle)} required maxLength={200} /></label>
                <label>Company<input value={company} onChange={edit(setCompany)} required maxLength={120} /></label>
                {add.isSuccess ? <p role="status">Saved. <Link to="/tracker">Open your tracker</Link></p> : <button className="button" disabled={add.isPending}>Add to my tracker</button>}
                <ErrorNote error={add.error} />
              </form>
            </>
          )}
        </section>
      </div>
    </>
  )
}
