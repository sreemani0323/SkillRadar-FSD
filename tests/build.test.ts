import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, it } from 'vitest'

// Runs the exact bundle that ships. Needs `npm run build` first, which CI always does.
const bundle = new URL('../.vercel/output/functions/api.func/index.mjs', import.meta.url)
it.skipIf(!existsSync(bundle))('the deployed function starts, and says so when no database is set', async () => {
  delete process.env.DATABASE_URL
  const { default: handler } = await import(/* @vite-ignore */ bundle.href)
  const server = createServer(handler).listen(0)
  try {
    const res = await fetch(`http://localhost:${(server.address() as AddressInfo).port}/api/health`)
    expect(res.status).toBe(503)
    expect((await res.json()).error).toContain('DATABASE_URL')
  } finally { server.close() }
  const config = JSON.parse(await readFile(new URL('../../config.json', bundle), 'utf8'))
  expect(config.version).toBe(3)
})
