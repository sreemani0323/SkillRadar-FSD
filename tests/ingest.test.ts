import { afterAll, beforeAll, expect, it } from 'vitest'
import { createApp } from '../server/app'
import { migrate, type Db } from '../server/db'
import { testDb } from './db'
import { ingest } from '../server/ingest/run'
import { ACME, BOARDS, fakeInternet } from './fixtures'

// These run in order and share one database, following a board through several days.
let db: Db
const net = fakeInternet()
const run = () => ingest(db, { boards: BOARDS, fetcher: net.fetcher })
const open = async () => (await db.query<{ title: string }>('select title from jobs where closed_at is null order by title')).rows.map((r) => r.title)
beforeAll(async () => { db = await testDb(); await migrate(db) }, 60_000)
afterAll(() => db.close())

it('migrates once', async () => expect(await migrate(db)).toEqual([]))

it('loads every source and drops non-tech and overseas jobs', async () => {
  expect(await run()).toMatchObject({ added: 6, updated: 0, closed: 0, failed: [] })
  expect(await open()).toEqual(['Backend Engineer', 'Frontend Developer', 'QA Engineer', 'SDE I', 'Senior Data Engineer', 'Software Engineer Intern'])
  expect(net.state.detailCalls).toBe(1) // the sales job's details were never requested
})

it('is idempotent and does not download known postings again', async () => {
  net.state.acme = net.state.acme.map((j) => ({ ...j }))
  const again = await run()
  expect(again).toMatchObject({ added: 0, closed: 0 })
  expect(net.state.detailCalls).toBe(1)
})

it('alerts on new jobs once', async () => {
  const { rows: [u] } = await db.query("insert into users (name) values ('G') returning id")
  await db.query("insert into sessions values ('x', $1, now() + interval '1 day')", [u!.id])
  await db.query(`insert into alerts (user_id, name, filters) values ($1, 'Rust', '{"skill":"rust"}')`, [u!.id])
  net.state.acme = [...ACME, { id: 7, title: 'Systems Developer', content: '<h3>Requirements</h3><p>Rust and Linux</p>' }]
  expect(await run()).toMatchObject({ added: 1, notified: 1 })
  expect(await run()).toMatchObject({ added: 0, notified: 0 })
  expect((await db.query('select title from notifications')).rows).toEqual([{ title: '1 new job matches “Rust”' }])
})

it('hides repeat postings of one opening and shows the newest', async () => {
  net.state.acme = [...net.state.acme, { id: 8, title: 'Backend Engineer', content: '<p>Java, SQL and Docker</p>', days: 0.1 }]
  await run()
  const { jobs } = await (await createApp(db).request('/api/jobs?q=backend')).json() as any
  expect(jobs).toHaveLength(1)
  expect(jobs[0].url).toMatch(/8$/)
})

it('closes jobs that disappear and reopens them if they return', async () => {
  net.state.acme = net.state.acme.filter((j) => j.id !== 2)
  expect(await run()).toMatchObject({ closed: 1 })
  expect(await open()).not.toContain('Frontend Developer')
  net.state.acme.push(ACME[1]!)
  await run()
  expect(await open()).toContain('Frontend Developer')
})

it('survives an outage or an empty reply without closing anything', async () => {
  const before = await open()
  net.state.down.add('lever')
  net.state.acme = []
  const out = await run()
  expect(out.failed.map((f) => f.company)).toEqual(['Globex'])
  expect(out.closed).toBe(0)
  expect(await open()).toEqual(before)
})
