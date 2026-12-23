import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { parseSkillList } from '../../shared/extract'
import { SKILLS, skillName } from '../../shared/taxonomy'
import { useAuth } from './api'
import { skillsFromFile } from './resume'

export const ErrorNote = ({ error, retry }: { error: Error | null; retry?: () => void }) =>
  error ? <p className="error" role="alert">{error.message} {retry && <button className="link" onClick={retry}>Try again</button>}</p> : null

export const Loading = ({ what }: { what: string }) => <p className="quiet" role="status">Loading {what}…</p>

export const Empty = ({ title, page = false, children }: { title: string; page?: boolean; children: ReactNode }) => <div className="empty">{page ? <h1>{title}</h1> : <h2>{title}</h2>}{children}</div>

export function SkillPicker({ value, onChange, resume = false }: { value: string[]; onChange: (s: string[]) => void; resume?: boolean }) {
  const [text, setText] = useState('')
  const [active, setActive] = useState(0)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [reading, setReading] = useState(false)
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
  const add = (slug: string) => { onChange([...value, slug]); setText(''); setActive(0); setNote(null) }
  const addList = (list: string) => {
    const { slugs, unknown } = parseSkillList(list)
    const fresh = slugs.filter((s) => !value.includes(s))
    if (fresh.length) onChange([...value, ...fresh])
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
      onChange([...value, ...fresh])
      setNote({ ok: true, text: fresh.length ? `Added ${fresh.length} from ${f.name}. Remove any you wouldn’t want to be asked about.` : `Everything in ${f.name} was already listed.` })
    } catch (e) { setNote({ ok: false, text: (e as Error).message }) } finally { setReading(false) }
  }
  return (
    <div className="picker">
      <label htmlFor={id}>Skills you have</label>
      <div className="picker-box">
        {value.map((s) => <span className="chip" key={s}>{skillName(s)}<button aria-label={`Remove ${skillName(s)}`} onClick={() => onChange(value.filter((v) => v !== s))}>×</button></span>)}
        <input id={id} value={text} placeholder={value.length ? 'Add another' : 'Python, React, SQL'} autoComplete="off" role="combobox" aria-expanded={options.length > 0} aria-controls={`${id}-list`}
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
            else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
          }} />
      </div>
      {text.trim() && (
        <ul className="options" id={`${id}-list`} role="listbox">
          {options.map((k, i) => <li key={k.slug} id={`${id}-${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => { e.preventDefault(); add(k.slug) }}>{k.name}</li>)}
          {!options.length && <li className="quiet">SkillRadar doesn’t track “{text.trim()}” yet</li>}
        </ul>
      )}
      {resume && (
        <div className="resume">
          <button className="button plain" disabled={reading} onClick={() => file.current?.click()}>{reading ? 'Reading…' : 'Read from my résumé'}</button>
          <span className="quiet">Read in your browser, never uploaded</span>
          <input ref={file} type="file" accept=".pdf,.txt,.md" hidden aria-label="Résumé file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f) }} />
        </div>
      )}
      {note && <p className={note.ok ? 'quiet' : 'error'} role="status">{note.text}</p>}
    </div>
  )
}

export function AuthPanel({ reason }: { reason?: string }) {
  const [mode, setMode] = useState<'register' | 'login'>('register')
  const submit = useAuth(mode)
  const guest = useAuth('guest')
  return (
    <section className="auth">
      <h1>{mode === 'register' ? 'Create an account' : 'Sign in'}</h1>
      {reason && <p>{reason}</p>}
      <form key={mode} onSubmit={(e) => { e.preventDefault(); submit.mutate(Object.fromEntries(new FormData(e.currentTarget))) }}>
        {mode === 'register' && <label>Name<input name="name" autoComplete="name" required maxLength={80} /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" minLength={8} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required /></label>
        <ErrorNote error={submit.error} />
        <button className="button" disabled={submit.isPending}>{mode === 'register' ? 'Create account' : 'Sign in'}</button>
      </form>
      <p><button className="link" onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); submit.reset() }}>{mode === 'register' ? 'I already have an account' : 'I need an account'}</button></p>
      <hr />
      <p>Just looking? Guest work is kept for a week, and moves with you if you register.</p>
      <ErrorNote error={guest.error} />
      <button className="button plain" disabled={guest.isPending} onClick={() => guest.mutate()}>Continue as guest</button>
    </section>
  )
}
