import { closure } from '../shared/taxonomy'
import { matcher, type CatalogJob, type JobFilters } from '../shared/filter'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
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

const catalog = async (): Promise<CatalogJob[]> => (await client()('GET', '/catalog')).body.jobs

describe('jobs', () => {
  it('publishes only tech jobs in India, newest first, and lets the CDN keep them', async () => {
    const { body, headers } = await client()('GET', '/catalog')
    expect(body.jobs).toHaveLength(6)
    expect(body.jobs[0].title).toBe('Backend Engineer')
    expect(body.lastRun).toMatchObject({ ok: 3, boards: 3 })
    expect(headers.get('cache-control')).toMatch(/s-maxage=\d+.*stale-if-error/)
    expect(headers.get('set-cookie')).toBeNull()
  })
  it.each<[JobFilters, string[]]>([[{ q: 'k8s' }, ['Backend Engineer']], [{ q: 'front' }, ['Frontend Developer']], [{ q: 'acme data' }, ['Senior Data Engineer']], [{ city: 'Hyderabad' }, ['Senior Data Engineer']], [{ level: 'intern' }, ['Software Engineer Intern']], [{ level: 'early', q: 'python' }, ['Backend Engineer', 'Software Engineer Intern']], [{ company: 'globex' }, ['SDE I']], [{ family: 'qa' }, ['QA Engineer']], [{ remote: true, skill: 'python' }, ['Software Engineer Intern']], [{ q: "'; drop table jobs; --" }, []], [{ q: '((%' }, []]])('filters by %j', async (f, titles) => {
    expect((await catalog()).filter(matcher(f)).map((j) => j.title)).toEqual(titles)
  })
  it('doesn’t take one skill for another that starts the same way', async () => {
    const jobs = (await catalog()).filter(matcher({ q: 'java' }))
    expect(jobs.length).toBeGreaterThan(0)
    expect(jobs.every((j) => j.skills.some(([s]) => s === 'java'))).toBe(true)
    expect((await catalog()).filter(matcher({ fit: true }, closure(['python', 'git', 'sql']))).map((j) => j.title)).toEqual(['Software Engineer Intern'])
  })
  it('rejects bad input with a readable message', async () => {
    expect((await client()('GET', '/jobs/abc')).status).toBe(400)
    expect((await client()('GET', '/jobs/999999')).status).toBe(404)
    expect((await client()('GET', '/jobs/99999999999')).status).toBe(400)
  })
  it('serves one job as plain text, the same to everyone', async () => {
    const { id } = (await catalog()).find((j) => j.title === 'Frontend Developer')!
    const { body, headers } = await client()('GET', `/jobs/${id}`)
    expect(body.description).not.toMatch(/<|onerror/)
    expect(body.url).toMatch(/^https:/)
    expect(headers.get('cache-control')).toContain('public')
    expect((await client()('GET', '/jobs/999999')).headers.get('cache-control')).toBe('no-store')
  })
  it('reports health, and fails when imports have stopped', async () => {
    expect(await client()('GET', '/health')).toMatchObject({ status: 200, body: { ok: true, hoursSinceImport: 0, boards: '3 of 3' } })
    await db.query("update ingest_runs set finished_at = finished_at - interval '3 days'")
    expect((await client()('GET', '/health')).status).toBe(503)
    await db.query("update ingest_runs set finished_at = finished_at + interval '3 days'")
  })
  it('accepts crash reports but limits them', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const codes = []
    for (let i = 0; i < 21; i++) codes.push((await client()('POST', '/errors', { message: 'boom', path: '/jobs' })).status)
    spy.mockRestore()
    expect([codes[0], codes.at(-1)]).toEqual([200, 429])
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
  it('lets someone back in with a recovery code, once, and signs other devices out', async () => {
    const c = client(), address = `user${++n}@example.com`
    const { recoveryCode } = (await c('POST', '/auth/register', { name: 'R', email: address, password: 'correct horse' })).body
    expect(JSON.stringify((await db.query('select * from users where email = $1', [address])).rows)).not.toContain(recoveryCode)
    expect((await client()('POST', '/auth/recover', { email: address, code: 'AAAAA-AAAAA-AAAAA-AAAAA', password: 'new password' })).status).toBe(401)
    expect((await client()('POST', '/auth/recover', { email: 'nobody@example.com', code: recoveryCode, password: 'new password' })).status).toBe(401)
    const d = client()
    const used = await d('POST', '/auth/recover', { email: address, code: ` ${recoveryCode.toLowerCase().replaceAll('-', ' ')} `, password: 'new password' })
    expect(used.status).toBe(200)
    expect(used.body.recoveryCode).not.toBe(recoveryCode)
    expect((await d('GET', '/me')).body.user.email).toBe(address)
    expect((await c('GET', '/me')).body.user).toBeNull()
    expect((await client()('POST', '/auth/recover', { email: address, code: recoveryCode, password: 'another one' })).status).toBe(401)
    expect((await client()('POST', '/auth/login', { email: address, password: 'correct horse' })).status).toBe(401)
    expect((await client()('POST', '/auth/login', { email: address, password: 'new password' })).status).toBe(200)
  })
  it('asks for the password before replacing a recovery code', async () => {
    const { c } = await member()
    expect((await c('POST', '/me/recovery-code', { password: 'wrong password' })).status).toBe(401)
    expect((await c('POST', '/me/recovery-code', { password: 'correct horse' })).body.recoveryCode).toMatch(/^(\w{5}-){3}\w{5}$/)
    const guest = client()
    await guest('POST', '/auth/guest', {})
    expect((await guest('POST', '/me/recovery-code', { password: 'x' })).status).toBe(401)
  })
  it('exports and then erases everything it holds about someone', async () => {
    const { c, email } = await member()
    await c('POST', '/applications', { title: 'SDE', company: 'Elsewhere', notes: 'call back' })
    await c('POST', '/alerts', { name: 'Fits', filters: { fit: true, level: 'early' } })
    const { body } = await c('GET', '/me/export')
    expect(body).toMatchObject({ account: { email }, applications: [{ notes: 'call back' }], history: [{ to_stage: 'applied' }], alerts: [{ name: 'Fits' }] })
    expect(JSON.stringify(body)).not.toMatch(/hash/)
    const count = async () => (await db.query<{ n: number }>("select ((select count(*) from applications where company = 'Elsewhere' and notes = 'call back') + (select count(*) from users where email = $1))::int as n", [email])).rows[0]!.n
    expect(await count()).toBe(2)
    expect((await c('DELETE', '/me')).status).toBe(200)
    expect(await count()).toBe(0)
  })
  it('extends a session past its halfway point, and only then', async () => {
    const { c, email } = await member()
    expect((await c('GET', '/me')).headers.get('set-cookie')).toBeNull()
    await db.query("update sessions set expires_at = now() + interval '3 days' where user_id = (select id from users where email = $1)", [email])
    expect((await c('GET', '/me')).headers.get('set-cookie')).toContain('Max-Age=2592000')
    expect((await c('GET', '/me')).body.user.email).toBe(email)
  })
  it('requires sign-in for personal data', async () => {
    for (const p of ['/applications', '/alerts', '/me/export']) expect((await client()('GET', p)).status).toBe(401)
  })
})

describe('applications', () => {
  it('tracks a job once, records history and counts stages ever reached', async () => {
    const { c } = await member()
    const jobId = (await catalog())[0]!.id
    const a = (await c('POST', '/applications', { jobId })).body
    expect(a).toMatchObject({ stage: 'saved', version: 1, title: 'Backend Engineer' })
    expect((await c('POST', '/applications', { jobId })).status).toBe(409)
    for (const [i, stage] of ['applied', 'interview', 'rejected'].entries()) expect((await c('PATCH', `/applications/${a.id}`, { stage, version: i + 1 })).status).toBe(200)
    const { body } = await c('GET', '/applications')
    expect(body.reached).toMatchObject({ applied: 1, interview: 1, rejected: 1 })
    expect((await c('GET', `/applications/${a.id}/events`)).body.events.map((e: any) => e.to)).toEqual(['saved', 'applied', 'interview', 'rejected'])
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
