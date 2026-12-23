import { migrate } from '../server/db'
import { ingest } from '../server/ingest/run'
import { connect } from './connect'

const db = await connect()
await migrate(db)
const t = Date.now()
const out = await ingest(db, { log: (r) => console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.company.padEnd(14)} fetched ${String(r.fetched).padStart(4)}  kept ${String(r.kept).padStart(3)}  +${r.added} ~${r.updated} -${r.closed} ${r.error ?? ''}`) })
console.log(`\n${out.added} added, ${out.updated} updated, ${out.closed} closed, ${out.notified} notifications, ${((Date.now() - t) / 1000).toFixed(1)}s`)
if (out.newsError) console.warn('News failed:', out.newsError)
await db.close()
// A few boards failing is normal; most of them failing should turn the scheduled job red.
if (out.failed.length > out.results.length / 2) process.exit(1)
