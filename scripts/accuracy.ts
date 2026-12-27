// npm run accuracy            score the extractor against the hand-read postings
// npm run accuracy -- --list  also list every mistake
// npm run accuracy -- --load  first copy the postings' text out of the database
import { mkdirSync, writeFileSync } from 'node:fs'
import { labels, measure, texts, TEXTS, type Posting } from '../accuracy/measure'

const rows = labels()
if (process.argv.includes('--load')) {
  const { connect } = await import('./connect')
  const db = await connect()
  const { rows: jobs } = await db.query<Posting & { key: string }>(`select c.slug || ':' || j.external_id as key, j.title, c.name as company, j.description from jobs j join companies c on c.id = j.company_id where c.slug || ':' || j.external_id = any($1)`, [rows.map((r) => r.key)])
  await db.close()
  mkdirSync('.data', { recursive: true })
  // Keeps what an earlier run saved: employers edit and remove postings.
  writeFileSync(TEXTS, JSON.stringify({ ...Object.fromEntries(jobs.map(({ key, ...job }) => [key, job])), ...texts() }))
}
const postings = texts()
if (!postings) { console.error('No posting text yet. Run `npm run ingest`, then `npm run accuracy -- --load`.'); process.exit(1) }
const pct = (n: number) => `${(100 * n).toFixed(1)}%`
for (const half of ['tune', 'held']) {
  const m = measure(rows.filter((r) => r.half === half), postings)
  console.log(`\n${half}: ${m.jobs} postings`)
  for (const [name, t] of [['skills found', m.found], ['must-haves', m.must]] as const) console.log(`  ${name.padEnd(14)} precision ${pct(t.precision)}  recall ${pct(t.recall)}  F1 ${pct(t.f1)}`)
  console.log(`  years ${pct(m.years)}  level ${pct(m.level)}  strong-fit verdicts ${pct(m.verdicts)}  average score error ${(100 * m.scoreError).toFixed(1)} points`)
  if (process.argv.includes('--list')) console.log(m.notes.map((n) => '  ' + n).join('\n'))
}
