import { serve } from '@hono/node-server'
import { createServer } from 'vite'
import { migrate } from '../server/db'
import { ingest } from '../server/ingest/run'
import { createApp } from '../server/app'
import { connect } from './connect'

const db = await connect()
await migrate(db)
serve({ fetch: createApp(db).fetch, port: 8787, hostname: '127.0.0.1' })
const vite = await createServer({ configFile: 'vite.config.ts' })
await vite.listen()
vite.printUrls()
const { rows } = await db.query('select 1 from jobs limit 1')
if (!rows.length) {
  console.log('Empty database: loading live jobs. This takes a minute or two, and the app fills in as it goes.')
  const out = await ingest(db)
  console.log(`Loaded ${out.added} jobs.`)
}
