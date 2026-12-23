import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { createApp } from '../server/app'
import type { Db } from '../server/db'

/** Serves the built frontend and the API from one port, as production does. */
export function serveAll(db: Db, port: number) {
  const root = new Hono()
  root.route('/', createApp(db))
  root.use('*', serveStatic({ root: './dist' }))
  root.get('*', serveStatic({ path: './dist/index.html' }))
  return serve({ fetch: root.fetch, port, hostname: '127.0.0.1' }, () => console.log(`http://localhost:${port}`))
}
