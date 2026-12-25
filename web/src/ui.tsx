import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, type To } from 'react-router'
import { parseSkillList, type JobSkill } from '../../shared/extract'
import { inReach, type CatalogJob } from '../../shared/filter'
import { isStrong, judgeable, oneSkillAway, score, units } from '../../shared/match'
import { closure, SKILLS, skillName } from '../../shared/taxonomy'
import { ago, plural, useAuth, usePageTitle, useSkills } from './api'
import { skillsFromFile } from './resume'

export const ErrorNote = ({ error, retry }: { error: Error | null; retry?: () => void }) =>
  error ? <p className="error" role="alert">{error.message} {retry && <button className="link" onClick={retry}>Try again</button>}</p> : null

export const Loading = ({ what }: { what: string }) => <p className="quiet loading" role="status">Loading {what}…</p>

export const Empty = ({ title, page = false, children }: { title: string; page?: boolean; children: ReactNode }) => <div className="empty">{page ? <h1>{title}</h1> : <h2>{title}</h2>}{children}</div>

/** An answer-sheet bubble that fills with ink as `value` goes from 0 to 1. */
export function Bubble({ value, className = '' }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(1, value))
  return (
    <svg className={`bubble ${className}`} viewBox="0 0 20 20" aria-hidden="true">
      <clipPath id={`b${Math.round(v * 100)}`}><rect x="0" y={18 - 16 * v} width="20" height="20" /></clipPath>
      <circle cx="10" cy="10" r="8" className="rim" />{v > 0 && <circle cx="10" cy="10" r="8" className="ink" clipPath={v < 1 ? `url(#b${Math.round(v * 100)})` : undefined} />}
    </svg>
  )
}

export const years = (j: Pick<CatalogJob, 'minYears' | 'maxYears'>) => j.minYears === null ? 'Experience not stated' : j.maxYears ? `${j.minYears}–${j.maxYears} years` : j.minYears === 0 ? 'No experience needed' : `${j.minYears}+ years`

/** What the match means in words. A bare percentage makes people guess whether it is good. */
export const verdict = (score: number, away: string | null, job: Pick<CatalogJob, 'level' | 'minYears'>) => isStrong(score) ? !inReach(job) ? 'Skills fit, asks for more experience' : 'Strong fit' : away ? `1 skill away: ${skillName(away)}` : score >= 0.35 ? 'Partial fit' : 'Not yet'

export const place = (j: { location: string; remote: boolean; cities?: string[] }) => `${j.cities?.join(', ') || j.location}${j.remote && !j.location.startsWith('Remote') ? ' or remote' : ''}`
/** Boards leave old postings up, and applying to one that was filled long ago is a wasted evening. */
const STALE_DAYS = 90
export const posted = (iso: string) => `Posted ${ago(iso)}${Date.now() - Date.parse(iso) > STALE_DAYS * 86_400_000 ? ', may be filled' : ''}`

/** The skills a posting asks for as a sheet to fill in. Tapping an empty one says "I know this". */
export function Asks({ skills: asked, job }: { skills: JobSkill[]; job: Pick<CatalogJob, 'level' | 'minYears'> }) {
  const { skills, setSkills } = useSkills()
  const known = useMemo(() => closure(skills), [skills])
  const us = units(asked)
  if (!us.length) return null
  const has = (u: { options: string[] }) => u.options.some((o) => known.has(o))
  const have = us.filter(has).length
  const s = judgeable(asked) ? score(us, known) ?? 0 : null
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
      <p className={isStrong(s) ? 'yes' : 'quiet'}>{s === null ? 'This posting names too few skills to judge the fit.' : verdict(s, oneSkillAway(us, known), job)}</p>
      <div className="fit-lists">{sheet('Must have', us.filter((u) => u.weight === 1))}{sheet('Nice to have, or mentioned', us.filter((u) => u.weight < 1))}</div>
      {have < us.length && <p className="quiet">Know one of these already? Tap it to fill it in.</p>}
    </section>
  )
}

export function JobRow({ job, score, away, to, current }: { job: CatalogJob; score: number | null; away?: string | null; to: To; current?: boolean }) {
  return (
    <li className="job"><Link to={to} aria-current={current ? 'true' : undefined}>
      {score !== null && <Bubble value={isStrong(score) ? 1 : score} />}
      <div>
        <h3>{job.title}</h3>
        <p>{job.company}, {place(job)}</p>
        <p className="job-facts"><span>{years(job)}</span><span>{posted(job.postedAt)}</span>{score !== null && <span className={isStrong(score) ? 'yes' : ''}>{verdict(score, away ?? null, job)}</span>}</p>
      </div>
    </Link></li>
  )
}

/** What someone finishing an Indian computing degree is likely to have met. Recognising beats recalling. */
const COMMON = ['python', 'java', 'c', 'cpp', 'javascript', 'html', 'css', 'react', 'nodejs', 'sql', 'mysql', 'mongodb', 'git', 'linux', 'dsa', 'oop', 'aws', 'ml']
const SHORT: Record<string, string> = { dsa: 'DSA', oop: 'OOP' }

export function SkillPicker({ value, onChange }: { value: string[]; onChange: (s: string[]) => void }) {
  const [text, setText] = useState('')
  const [active, setActive] = useState(0)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [reading, setReading] = useState(false)
  // Skills found by search or résumé keep their place after being turned off, so an undo is one tap.
  const [extras, setExtras] = useState<string[]>([])
  const shown = [...new Set([...COMMON, ...extras, ...value])]
  const file = useRef<HTMLInputElement>(null)
  const id = useId()
  const options = useMemo(() => {
    const t = text.trim().toLowerCase()
    if (!t) return []
    const rank = (k: (typeof SKILLS)[number]) => {
      const names = [k.name.toLowerCase(), k.slug, ...k.aliases]
      return names.includes(t) ? 0 : names.some((n) => n.startsWith(t)) ? 1 : names.some((n) => n.includes(t)) ? 2 : 9
    }
    return SKILLS.filter((k) => !value.includes(k.slug)).map((k) => ({ k, r: rank(k) })).filter((x) => x.r < 9).sort((a, b) => a.r - b.r).slice(0, 7).map((x) => x.k)
  }, [text, value])
  const save = (next: string[]) => { setExtras((e) => [...new Set([...e, ...value, ...next])]); onChange(next) }
  const add = (slug: string) => { save([...value, slug]); setText(''); setActive(0); setNote(null) }
  const addList = (list: string) => {
    const { slugs, unknown } = parseSkillList(list)
    const fresh = slugs.filter((s) => !value.includes(s))
    if (fresh.length) save([...value, ...fresh])
    setText(''); setActive(0)
    setNote(unknown.length ? { ok: false, text: `SkillRadar doesn’t track ${unknown.map((u) => `“${u}”`).join(', ')} yet` } : null)
  }
  const type = (next: string) => {
    // Phone keyboards send no usable keydown for a comma, so it is handled here as well.
    const [first, ...rest] = next.split(/[,;]/)
    if (!rest.length) { setText(next); setActive(0) }
    else if (rest.some((r) => r.trim())) addList(next)
    else if (options[active]) add(options[active].slug)
    else setText(first!)
  }
  const read = async (f: File) => {
    setReading(true); setNote(null)
    try {
      const fresh = (await skillsFromFile(f)).filter((s) => !value.includes(s))
      save([...value, ...fresh])
      setNote({ ok: true, text: fresh.length ? `Filled in ${fresh.length} from ${f.name}. Tap off any you wouldn’t want to be asked about.` : `Everything in ${f.name} was already filled in.` })
    } catch (e) { setNote({ ok: false, text: (e as Error).message }) } finally { setReading(false) }
  }
  return (
    <div className="picker">
      <div className="skills" role="group" aria-label="Your skills">
        {shown.map((s) => {
          const on = value.includes(s)
          return <button key={s} className="skill" aria-pressed={on} title={SHORT[s] && skillName(s)} onClick={() => { setNote(null); save(on ? value.filter((v) => v !== s) : [...value, s]) }}><Bubble value={on ? 1 : 0} />{SHORT[s] ?? skillName(s)}</button>
        })}
      </div>
      <div className="picker-more">
        <div className="search">
          <label htmlFor={id} className="sr">Add another skill</label>
          <input id={id} value={text} placeholder="Add another, like Docker" autoComplete="off" role="combobox" aria-expanded={options.length > 0} aria-controls={`${id}-list`}
            aria-activedescendant={options[active] ? `${id}-${active}` : undefined}
            onChange={(e) => type(e.target.value)}
            onPaste={(e) => {
              // A text input drops line breaks, which would join one-per-line skills together.
              const pasted = e.clipboardData.getData('text')
              if (/[\r\n]/.test(pasted.trim())) { e.preventDefault(); addList(`${text}${pasted}`) }
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, options.length - 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
              else if ((e.key === 'Enter' || e.key === ',') && text.trim()) { e.preventDefault(); if (options[active]) add(options[active].slug) }
              else if (e.key === 'Escape') setText('')
            }} />
          {text.trim() && (
            <ul className="options" id={`${id}-list`} role="listbox" aria-label="Matching skills">
              {options.map((k, i) => <li key={k.slug} id={`${id}-${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => { e.preventDefault(); add(k.slug) }}>{k.name}</li>)}
              {!options.length && <li className="quiet" role="option" aria-selected="false" aria-disabled="true">SkillRadar doesn’t track “{text.trim()}” yet</li>}
            </ul>
          )}
        </div>
        <button className="button plain" disabled={reading} onClick={() => file.current?.click()}>{reading ? 'Reading…' : 'Fill from my résumé'}</button>
        <input ref={file} type="file" accept=".pdf,.txt,.md" hidden aria-label="Résumé file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f) }} />
      </div>
      <p className={note && !note.ok ? 'error' : 'quiet'} role="status">{note?.text ?? 'Your résumé is read on this device and never uploaded.'}</p>
    </div>
  )
}

const AUTH = { register: { title: 'Create an account', button: 'Create account' }, login: { title: 'Sign in', button: 'Sign in' }, recover: { title: 'Set a new password', button: 'Set password' } }
export function AuthPanel({ reason }: { reason?: string }) {
  const [mode, setMode] = useState<keyof typeof AUTH>('register')
  const { title, button } = AUTH[mode]
  usePageTitle(title)
  const submit = useAuth(mode)
  const guest = useAuth('guest')
  return (
    <section className="auth">
      <h1>{title}</h1>
      <p>{mode === 'recover' ? 'Enter the recovery code you were given when you signed up.' : reason}</p>
      <form key={mode} onSubmit={(e) => { e.preventDefault(); submit.mutate(Object.fromEntries(new FormData(e.currentTarget))) }}>
        {mode === 'register' && <label>Name<input name="name" autoComplete="name" required maxLength={80} /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        {mode === 'recover' && <label>Recovery code<input name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} required maxLength={60} placeholder="ABCDE-FGHJK-MNPQR-STUVW" /></label>}
        <label>{mode === 'recover' ? 'New password' : 'Password'}<input name="password" type="password" minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required aria-describedby={mode === 'login' ? undefined : 'pw'} /></label>
        {mode !== 'login' && <p id="pw" className="quiet">At least 8 characters.</p>}
        <ErrorNote error={submit.error} />
        <button className="button" disabled={submit.isPending}>{button}</button>
      </form>
      <p className="actions">
        <button className="link" onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); submit.reset() }}>{mode === 'register' ? 'I already have an account' : 'I need an account'}</button>
        {mode === 'login' && <button className="link" onClick={() => { setMode('recover'); submit.reset() }}>I forgot my password</button>}
      </p>
      <p className="quiet">We keep only what you enter here and what you track, and never share it. <Link to="/privacy">Privacy</Link></p>
      <div className="auth-guest">
        <h2>Not ready to sign up?</h2>
        <p>Guest work is kept for 30 days after your last visit, on this device only, and moves with you if you register.</p>
        <ErrorNote error={guest.error} />
        <button className="button plain" disabled={guest.isPending} onClick={() => guest.mutate()}>Continue as guest</button>
      </div>
    </section>
  )
}
