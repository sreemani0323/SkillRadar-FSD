import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { migrate, type Db } from '../server/db'
import { ingest } from '../server/ingest/run'
import { fetchJson, newLane, type Board, type Fetcher } from '../server/ingest/sources'
import { testDb } from './db'

const BOARDS = ['initrode', 'hooli'].map((token): Board => ({ ats: 'eightfold', token, slug: token, name: token, early: true }))
const need = (text: string) => `<h3>Requirements</h3><ul><li>${text}</li></ul>`
const JOBS = [
  { id: 1, name: 'Software Engineer', text: need('1+ years of experience with Java, SQL and Git') },
  { id: 2, name: 'Data Science Intern', text: need('Python and SQL') },
  { id: 3, name: 'Senior Software Engineer', text: need('Java and SQL') },
  { id: 4, name: 'Software Developer', text: need('8+ years of experience with Java and SQL') },
  { id: 5, name: 'Backend Developer', text: need('Java and SQL'), place: 'Austin, TX, United States' },
  { id: 6, name: 'Sales Manager', text: need('Excel') },
  ...Array.from({ length: 6 }, (_, i) => ({ id: 10 + i, name: 'Accountant', text: '' })),
]
let db: Db, asked: string[], jobs: typeof JOBS, refuseAfter: number
beforeAll(async () => { db = await testDb(); await migrate(db) }, 60_000)
beforeEach(async () => { await db.exec('truncate companies cascade'); asked = []; jobs = JOBS; refuseAfter = Infinity })
afterAll(() => db.close())

const fetcher: Fetcher = async (url) => {
  asked.push(url)
  if (asked.length > refuseAfter) throw Object.assign(new Error('HTTP 429'), { status: 429 })
  const q = new URL(url).searchParams, start = Number(q.get('start'))
  if (url.includes('/search')) return { data: { count: JOBS.length, positions: jobs.slice(start, start + 10).map((j) => ({ id: j.id, name: j.name, locations: [(j as any).place ?? 'Hyderabad, Telangana, India'], postedTs: Date.now() / 1000 - j.id * 86_400 })) } }
  return { data: { jobDescription: jobs.find((j) => String(j.id) === q.get('position_id'))!.text, publicUrl: `https://example.com/${q.get('position_id')}` } }
}
const run = (boards = BOARDS.slice(0, 1)) => ingest(db, { boards, fetcher, lane: newLane(0) })
const open = async () => (await db.query<{ title: string }>('select title from jobs where closed_at is null order by title')).rows.map((r) => r.title)
const details = () => asked.filter((u) => u.includes('position_details')).map((u) => new URL(u).searchParams.get('position_id'))

it('reads every page, keeps only early-career tech jobs in India, and never opens the rest', async () => {
  expect(await run()).toMatchObject({ added: 2, failed: [] })
  expect(await open()).toEqual(['Data Science Intern', 'Software Engineer'])
  expect(details()).toEqual(['1', '2', '4'])
})

it('remembers postings it turned down', async () => {
  await run(); asked = []
  expect(await run()).toMatchObject({ added: 0, updated: 0, closed: 0 })
  expect(details()).toEqual([])
  await run() // and still does the day after
  expect(details()).toEqual([])
})

it('stops asking every board once refused, and closes nothing', async () => {
  await run(); asked = []; refuseAfter = 0
  const out = await run(BOARDS)
  expect(asked).toHaveLength(1)
  expect(out.failed).toHaveLength(2)
  expect(await open()).toHaveLength(2)
})

it('keeps what it had read when refused partway, and finishes next time', async () => {
  refuseAfter = 3 // two pages and one posting
  expect(await run()).toMatchObject({ added: 1 })
  refuseAfter = Infinity
  expect(await run()).toMatchObject({ added: 1, closed: 0 })
  expect(await open()).toHaveLength(2)
})

it('closes nothing when refused partway through re-reading everything', async () => {
  await run()
  await db.exec("update jobs set content_hash = 'v0:old'") // as after a change of rules
  asked = []; refuseAfter = 3
  expect(await run()).toMatchObject({ added: 0, updated: 1, closed: 0 })
  expect(await open()).toHaveLength(2)
})

it('closes nothing when the list comes back short', async () => {
  await run(); jobs = JOBS.slice(5)
  const out = await run()
  expect(out.failed[0]?.error).toMatch(/Only 7 of 12/)
  expect(await open()).toHaveLength(2)
})

it('takes one refusal as final when told not to insist, but tries again otherwise', async () => {
  const web = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('', { status: 429 }))
  await expect(fetchJson('https://example.com', { insist: false })).rejects.toThrow('HTTP 429')
  expect(web).toHaveBeenCalledTimes(1)
  await expect(fetchJson('https://example.com')).rejects.toThrow('HTTP 429')
  expect(web).toHaveBeenCalledTimes(4)
  web.mockRestore()
})
