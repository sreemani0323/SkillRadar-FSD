import { closure } from '../shared/taxonomy'
import { score, units } from '../shared/match'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app'
import { migrate, type Db } from '../server/db'
import { testDb } from './db'
import { ingest } from '../server/ingest/run'
import { BOARDS, fakeInternet } from './fixtures'

let db: Db
let app: ReturnType<typeof createApp>
beforeAll(async () => {
  db = await testDb()
  await migrate(db)
  await ingest(db, { boards: BOARDS, fetcher: fakeInternet().fetcher })
  app = createApp(db)
}, 60_000)
afterAll(() => db.close())
beforeEach(() => db.query('delete from rate_limits'))

/** A tiny browser: keeps cookies and sends the Origin header the way a real one does. */
function client() {
  let cookie = ''
  return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.request(`http://localhost/api${path}`, { method, headers: { host: 'localhost', cookie, ...(method === 'GET' ? {} : { origin: 'http://localhost' }), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    const set = res.headers.get('set-cookie')
    if (set) cookie = set.split(', sr_session').at(-1)!.replace(/^(?!sr_session)/, 'sr_session').split(';')[0]!
    return { status: res.status, body: await res.json() as any, headers: res.headers }
  }
}
let n = 0
async function member() {
  const c = client()
  const email = `user${++n}@example.com`
  expect((await c('POST', '/auth/register', { name: 'Asha', email, password: 'correct horse' })).status).toBe(201)
  return { c, email }
}

describe('jobs', () => {
  it('lists only tech jobs in India, newest first without skills', async () => {
    const { body } = await client()('GET', '/jobs')
    expect(body.total).toBe(6)
    expect(body.jobs[0].title).toBe('Backend Engineer')
    expect(body.jobs[0].score).toBeNull()
  })
  it('ranks by match for visitors who send skills', async () => {
    const { body } = await client()('GET', '/jobs?skills=python,sql,git')
    expect(body.jobs[0]).toMatchObject({ title: 'Software Engineer Intern', score: 1 })
    const scores = body.jobs.map((j: any) => j.score)
    expect(scores).toEqual([...scores].sort((a, b) => b - a))
  })
  it.each([['q=k8s', ['Backend Engineer']], ['q=frontend', ['Frontend Developer']], ['city=Hyderabad', ['Senior Data Engineer']], ['level=intern', ['Software Engineer Intern']], ['level=early&q=python', ['Backend Engineer', 'Software Engineer Intern']], ['company=globex', ['SDE I']], ['family=qa', ['QA Engineer']]])('filters by %s', async (q, titles) => {
    expect((await client()('GET', `/jobs?${q}`)).body.jobs.map((j: any) => j.title)).toEqual(titles)
  })
  it('treats hostile search text as text', async () => {
    for (const q of ["'; drop table jobs; --", '((("', '%%%', '\\']) expect((await client()('GET', `/jobs?q=${encodeURIComponent(q)}`)).status).toBe(200)
    expect((await client()('GET', '/jobs')).body.total).toBe(6)
  })
  it('rejects bad input with a readable message', async () => {
    expect((await client()('GET', '/jobs?level=wizard')).status).toBe(400)
    expect((await client()('GET', '/jobs/abc')).status).toBe(400)
    expect((await client()('GET', '/jobs/999999')).status).toBe(404)
    expect((await client()('GET', '/jobs/99999999999')).status).toBe(400)
  })
  it('gives the browser a pool that scores the same as the server', async () => {
    const pool = (await client()('GET', '/pool')).body.jobs
    const { jobs } = (await client()('GET', '/jobs?skills=python,sql,git')).body
    const judged = jobs.filter((j: any) => j.score !== null)
    expect(judged.length).toBeGreaterThan(0)
    expect(pool.map((j: any) => j.id).sort()).toEqual(judged.map((j: any) => j.id).sort())
    const known = closure(['python', 'sql', 'git'])
    for (const j of judged) expect(score(units(pool.find((p: any) => p.id === j.id).skills.map(([slug, required, grp]: any) => ({ slug, required: Boolean(required), grp }))), known)).toBeCloseTo(j.score)
  })
  it('stores employer HTML as plain text', async () => {
    const { body } = await client()('GET', '/jobs?q=frontend')
    expect((await client()('GET', `/jobs/${body.jobs[0].id}`)).body.description).not.toMatch(/<|onerror/)
  })
  it('serves market, overview, news and plan', async () => {
    const c = client()
    expect((await c('GET', '/overview')).body).toMatchObject({ jobs: 6, companies: 3, lastRun: { ok: 3, boards: 3 } })
    expect((await c('GET', '/market')).body.skills[0].jobs).toBeGreaterThanOrEqual(3)
    expect((await c('GET', '/news')).body.news.map((s: any) => s.title)).toEqual(['PostgreSQL 19 released'])
    const p = (await c('POST', '/plan', { skills: ['python'] })).body
    expect(p.jobs).toBe(5) // the senior role is left out
    expect(p.steps.length).toBeGreaterThan(0)
    expect((await c('POST', '/plan', { skills: ['cobol'] })).status).toBe(400)
  })
})

describe('accounts', () => {
  it('signs up, out and in again, and keeps skills', async () => {
    const { c, email } = await member()
    await c('PATCH', '/me', { skills: ['python', 'python', 'sql'] })
    await c('POST', '/auth/logout')
    expect((await c('GET', '/me')).body.user).toBeNull()
    expect((await c('POST', '/auth/login', { email: email.toUpperCase(), password: 'correct horse' })).body.user.skills).toEqual(['python', 'sql'])
  })
  it('gives the same answer for a wrong password and an unknown email', async () => {
    const { email } = await member()
    const wrong = await client()('POST', '/auth/login', { email, password: 'wrong password' })
    const unknown = await client()('POST', '/auth/login', { email: 'nobody@example.com', password: 'wrong password' })
    expect([wrong.status, wrong.body]).toEqual([unknown.status, unknown.body])
    expect(wrong.status).toBe(401)
  })
  it('refuses a duplicate email', async () => {
    const { email } = await member()
    expect((await client()('POST', '/auth/register', { name: 'B', email, password: 'correct horse' })).status).toBe(409)
  })
  it('turns a guest into a member without losing work, and retires the guest cookie', async () => {
    const c = client()
    const guest = await c('POST', '/auth/guest', { skills: ['java'] })
    const oldCookie = guest.headers.get('set-cookie')!.split(';')[0]!
    await c('POST', '/applications', { title: 'SDE', company: 'Elsewhere' })
    const { body } = await c('POST', '/auth/register', { name: 'G', email: `guest${++n}@example.com`, password: 'correct horse' })
    expect(body.user).toMatchObject({ guest: false, skills: ['java'] })
    expect((await c('GET', '/applications')).body.applications).toHaveLength(1)
    expect((await client()('GET', '/me', undefined, { cookie: oldCookie })).body.user).toBeNull()
  })
  it('stores neither passwords nor usable session tokens', async () => {
    const { c } = await member()
    const cookie = (await c('GET', '/me')) && (await db.query('select token_hash from sessions')).rows
    expect(JSON.stringify([cookie, (await db.query('select * from users')).rows])).not.toContain('correct horse')
    expect((await client()('GET', '/me', undefined, { cookie: `sr_session=${cookie[0]!.token_hash}` })).body.user).toBeNull()
  })
  it('blocks cross-site writes and rate-limits password guessing', async () => {
    const c = client()
    expect((await c('POST', '/auth/guest', {}, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await c('POST', '/auth/guest', {}, { origin: 'null' })).status).toBe(403)
    const codes = []
    for (let i = 0; i < 17; i++) codes.push((await c('POST', '/auth/login', { email: 'bad' })).status)
    expect(codes[0]).toBe(400)
    expect(codes.at(-1)).toBe(429)
  })
  it('requires sign-in for personal data', async () => {
    for (const p of ['/applications', '/alerts']) expect((await client()('GET', p)).status).toBe(401)
  })
})

describe('applications', () => {
  it('tracks a job once, records history and counts stages ever reached', async () => {
    const { c } = await member()
    const jobId = (await c('GET', '/jobs')).body.jobs[0].id
    const a = (await c('POST', '/applications', { jobId })).body
    expect(a).toMatchObject({ stage: 'saved', version: 1, title: 'Backend Engineer' })
    expect((await c('POST', '/applications', { jobId })).status).toBe(409)
    for (const [i, stage] of ['applied', 'interview', 'rejected'].entries()) expect((await c('PATCH', `/applications/${a.id}`, { stage, version: i + 1 })).status).toBe(200)
    const { body } = await c('GET', '/applications')
    expect(body.reached).toMatchObject({ applied: 1, interview: 1, rejected: 1 })
    expect((await c('GET', `/applications/${a.id}/events`)).body.events.map((e: any) => e.to)).toEqual(['saved', 'applied', 'interview', 'rejected'])
    expect((await c('GET', `/jobs/${jobId}`)).body.application.stage).toBe('rejected')
  })
  it('rejects a stale edit instead of overwriting', async () => {
    const { c } = await member()
    const a = (await c('POST', '/applications', { title: 'SDE', company: 'X' })).body
    const [first, second] = await Promise.all([c('PATCH', `/applications/${a.id}`, { version: 1, notes: 'one' }), c('PATCH', `/applications/${a.id}`, { version: 1, notes: 'two' })])
    expect([first.status, second.status].sort()).toEqual([200, 409])
  })
  it('hides one person’s data from another', async () => {
    const [{ c: a }, { c: b }] = [await member(), await member()]
    const { id } = (await a('POST', '/applications', { title: 'Private', company: 'X' })).body
    expect((await b('PATCH', `/applications/${id}`, { version: 1, notes: 'hi' })).status).toBe(404)
    expect((await b('DELETE', `/applications/${id}`)).status).toBe(404)
    expect((await b('GET', `/applications/${id}/events`)).body.events).toEqual([])
    expect((await a('GET', '/applications')).body.applications).toHaveLength(1)
  })
  it('refuses javascript: links', async () => {
    const { c } = await member()
    expect((await c('POST', '/applications', { title: 'a', company: 'b', url: 'javascript:alert(1)' })).status).toBe(400)
  })
})
