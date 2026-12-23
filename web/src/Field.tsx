import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { TARGET } from '../../shared/match'
import { skillName } from '../../shared/taxonomy'
import { plural } from './api'
import type { Fit } from './fit'
import { verdict } from './ui'

/** Every job is one bubble, placed by how much of it you cover. Adding a skill moves bubbles over the line. */
export function Field({ fits, trying }: { fits: Fit[]; trying: { fits: Fit[]; slug: string } | null }) {
  const navigate = useNavigate()
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  useEffect(() => {
    const seen = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)))
    seen.observe(box.current!)
    return () => seen.disconnect()
  }, [])

  const bins = width < 520 ? 5 : 10
  const height = width < 520 ? 190 : 250
  const shown = trying?.fits ?? fits
  const layout = useMemo(() => {
    const binOf = (s: number) => Math.min(bins - 1, Math.floor(s * bins + 1e-9))
    const counts = Array<number>(bins).fill(0)
    for (const f of shown) counts[binOf(f.score)]!++
    const binW = width / bins
    const room = binW - 6
    // The largest bubble at which the fullest column still fits.
    let pitch = 19
    while (pitch > 3 && Math.ceil(Math.max(...counts) / Math.max(1, Math.floor(room / pitch))) * pitch > height) pitch -= 0.25
    const cols = Math.max(1, Math.floor(room / pitch))
    const inset = (binW - cols * pitch) / 2
    const next = Array<number>(bins).fill(0)
    const was = new Map(fits.map((f) => [f.job.id, f.strong]))
    return { pitch, binW, dots: shown.map((f) => {
      const b = binOf(f.score), i = next[b]!++
      return { f, x: b * binW + inset + (i % cols + 0.5) * pitch, y: height - (Math.floor(i / cols) + 0.5) * pitch, gained: f.strong && !was.get(f.job.id) }
    }) }
  }, [shown, fits, bins, width, height])

  const near = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top
    let best: number | null = null, d = 24
    for (const p of layout.dots) { const q = Math.hypot(p.x - x, p.y - y); if (q < d) { d = q; best = p.f.job.id } }
    if (best !== null) setPicked(best)
  }
  const pick = shown.find((f) => f.job.id === picked)
  const strong = shown.filter((f) => f.strong).length
  const line = TARGET * width
  return (
    <div className="field">
      <div className="field-ends" aria-hidden="true"><span>Fewer of your skills</span><span>Strong fit</span></div>
      <div ref={box} className="field-plot" style={{ height: height + 14 }}>
        {width > 0 && (
          <svg width={width} height={height + 14} role="img" aria-label={`${plural(shown.length, 'job')}, one bubble each. ${strong} past the strong-fit line.`} onPointerMove={near} onPointerDown={near}
            onPointerUp={(e) => { if (e.pointerType === 'mouse' && pick) void navigate(`/jobs/${pick.job.id}`) }}>
            <rect className="zone" x={line} y="0" width={width - line} height={height} />
            <line className="cut" x1={line} x2={line} y1="0" y2={height} />
            {Array.from({ length: bins }, (_, i) => <rect key={i} className="tick" x={(i + 0.5) * layout.binW - 7} y={height + 6} width="14" height="5" />)}
            {layout.dots.map((d) => <circle key={d.f.job.id} r={Math.max(1.5, layout.pitch / 2 - 1.5)} className={`dot${d.f.strong ? ' in' : ''}${d.gained ? ' gained' : ''}${d.f.job.id === picked ? ' picked' : ''}`} style={{ transform: `translate(${d.x}px, ${d.y}px)` }} />)}
          </svg>
        )}
      </div>
      <p className="field-note">{pick ? <><Link to={`/jobs/${pick.job.id}`}>{pick.job.title}</Link>, {pick.job.company}. {verdict(pick.score, pick.away, pick.job.minYears)}</> : trying ? <>Yellow bubbles are jobs {skillName(trying.slug)} would add.</> : 'Each bubble is one open job. Pick one to see it.'}</p>
    </div>
  )
}
