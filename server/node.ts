import { getRequestListener } from '@hono/node-server'
import { createApp } from './app'
import { connectPostgres, type Db } from './db'

/** Vercel entry point. The pool lives outside the handler so warm invocations reuse it. */
let handler: ReturnType<typeof getRequestListener> | undefined
let db: Db | undefined
export default async function vercel(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) {
  if (!handler) {
    const url = process.env.DATABASE_URL
    if (!url) {
      res.writeHead(503, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'The database isn’t connected yet. Set DATABASE_URL and redeploy.' }))
      return
    }
    db ??= await connectPostgres(url, 10_000) // answer with an error before the platform's 15 s limit cuts us off
    handler = getRequestListener(createApp(db).fetch)
  }
  return handler(req, res)
}
