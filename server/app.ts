import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import { z } from 'zod'
import type { Db } from './db'
import { checkPassword, currentUser, decoyHash, endSession, hashPassword, newRecoveryCode, publicUser, recoveryHash, renewSession, startSession, type User } from './auth'
import { familySchema, filtersSchema, skillsSchema } from './filters'
import { catalog, getJob, lastRun } from './jobs'
import { STAGES } from '../shared/taxonomy'

type Env = { Variables: { user: User } }
const stageSchema = z.enum(STAGES)
const idSchema = z.coerce.number().int().positive().max(2_147_483_647)
const link = z.string().trim().max(2000).refine((u) => /^https?:\/\//i.test(u), 'Links must start with http:// or https://')
const password = z.string().min(8, 'Use at least 8 characters').max(200)
const credentials = z.object({ email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')), password })
/** Boards are read daily, and the scheduler can run many hours late. Past this, something is wrong. */
const STALE_HOURS = 48

const fail = (status: 400 | 401 | 403 | 404 | 409 | 413 | 429, message: string): never => { throw new HTTPException(status, { message }) }
function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value)
  if (!r.success) { const i = r.error.issues[0]!; fail(400, i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message) }
  return r.data as z.output<S>
}
const body = async <S extends z.ZodType>(c: Context, schema: S) => parse(schema, await c.req.json().catch(() => fail(400, 'Expected a JSON body')))

export function createApp(db: Db) {
  const app = new Hono<Env>().basePath('/api')

  app.use(secureHeaders())
  app.use(async (c, next) => {
    // One line per request that reached the function, with nothing personal in it: no query, cookie or address.
    const started = performance.now(), id = c.req.header('x-vercel-id') ?? crypto.randomUUID()
    await next()
    const ms = Math.round(performance.now() - started)
    c.header('server-timing', `app;dur=${ms}`)
    if (process.env.VERCEL) console.log(JSON.stringify({ at: 'request', id, method: c.req.method, path: c.req.path, status: c.res.status, ms }))
  })
  app.use(bodyLimit({ maxSize: 64 * 1024, onError: () => fail(413, 'That request is too large') }))
  app.use(async (c, next) => {
    // Browsers always send Origin on cross-site writes. With SameSite=Lax this closes off CSRF.
    const origin = c.req.header('origin')
    if (!['GET', 'HEAD'].includes(c.req.method) && origin) {
      const host = c.req.header('x-forwarded-host') ?? c.req.header('host') ?? new URL(c.req.url).host
      let from = ''
      try { from = new URL(origin).host } catch { /* "null" and junk are rejected below */ }
      if (from !== host) fail(403, 'Cross-site request refused')
    }
    await next()
    if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store')
  })
  app.onError((e, c) => {
    if (e instanceof HTTPException) return c.json({ error: e.message }, e.status)
    console.error(c.req.method, c.req.path, e)
    return c.json({ error: 'Something went wrong on our side. Try again in a moment.' }, 500)
  })
  app.notFound((c) => c.json({ error: 'Not found' }, 404))

  /** A fixed-window limit kept in Postgres, because serverless instances share no memory. */
  const limit = (name: string, max: number, seconds: number): MiddlewareHandler => async (c, next) => {
    const ip = (c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0] ?? 'local').trim()
    const { rows } = await db.query<{ hits: number }>(`insert into rate_limits (key, hits, resets_at) values ($1, 1, now() + make_interval(secs => $2))
      on conflict (key) do update set hits = case when rate_limits.resets_at < now() then 1 else rate_limits.hits + 1 end,
        resets_at = case when rate_limits.resets_at < now() then excluded.resets_at else rate_limits.resets_at end returning hits`, [`${name}:${ip}`, seconds])
    if (rows[0]!.hits > max) fail(429, 'Too many attempts. Wait a few minutes and try again.')
    await next()
  }
  const signedIn: MiddlewareHandler<Env> = async (c, next) => {
    c.set('user', (await currentUser(c, db)) ?? fail(401, 'Sign in to do that'))
    await next()
  }
  /**
   * Jobs change once a day, so the CDN answers nearly every visitor from a city near them. It refreshes behind
   * the scenes, and keeps serving the last good copy for a week if the function or the database is down.
   */
  const cached = (c: Context) => c.header('cache-control', 'public, max-age=60, s-maxage=1800, stale-while-revalidate=86400, stale-if-error=604800')

  /** For an uptime monitor. It also fails when the daily import has stopped, which otherwise nobody would notice. */
  app.get('/health', async (c) => {
    const run = await lastRun(db)
    const hours = run && Math.round((Date.now() - new Date(run.finishedAt).getTime()) / 3_600_000)
    const ok = hours !== null && hours < STALE_HOURS
    return c.json({ ok, hoursSinceImport: hours, boards: run && `${run.ok} of ${run.boards}` }, ok ? 200 : 503)
  })
  app.post('/errors', limit('errors', 20, 3600), async (c) => {
    const report = await body(c, z.object({ message: z.string().max(500), stack: z.string().max(4000).default(''), path: z.string().max(200) }))
    console.error(JSON.stringify({ at: 'browser', ...report }))
    return c.json({ ok: true })
  })

  // Account
  app.get('/me', async (c) => {
    const u = await currentUser(c, db)
    if (u) await renewSession(c, db, u.email === null)
    return c.json({ user: u && publicUser(u) })
  })
  app.post('/auth/guest', limit('guest', 20, 3600), async (c) => {
    const existing = await currentUser(c, db)
    if (existing) return c.json({ user: publicUser(existing) })
    const { skills } = await body(c, z.object({ skills: skillsSchema.default([]) }))
    const { rows: [u] } = await db.query<User>("insert into users (name, skills) values ('Guest', $1::text[]) returning *", [skills])
    await startSession(c, db, u!.id, true)
    return c.json({ user: publicUser(u!) }, 201)
  })
  app.post('/auth/register', limit('auth', 15, 900), async (c) => {
    const input = await body(c, credentials.extend({ name: z.string().trim().min(1, 'Enter your name').max(80) }))
    const guest = await currentUser(c, db)
    if (guest?.email) fail(409, 'You are already signed in')
    const hash = await hashPassword(input.password), recoveryCode = newRecoveryCode()
    try {
      // Registering as a guest upgrades the same row, so skills and tracked jobs carry over.
      const { rows: [u] } = guest
        ? await db.query<User>('update users set email = $1, name = $2, password_hash = $3, recovery_hash = $4 where id = $5 returning *', [input.email, input.name, hash, recoveryHash(recoveryCode), guest.id])
        : await db.query<User>('insert into users (email, name, password_hash, recovery_hash) values ($1, $2, $3, $4) returning *', [input.email, input.name, hash, recoveryHash(recoveryCode)])
      await endSession(c, db)
      await startSession(c, db, u!.id, false)
      return c.json({ user: publicUser(u!), recoveryCode }, 201)
    } catch (e: any) {
      if (e.code === '23505') fail(409, 'That email already has an account. Sign in instead.')
      throw e
    }
  })
  app.post('/auth/login', limit('auth', 15, 900), async (c) => {
    const input = await body(c, credentials)
    const { rows: [u] } = await db.query<User & { password_hash: string }>('select * from users where email = $1', [input.email])
    const ok = await checkPassword(input.password, u?.password_hash ?? await decoyHash())
    if (!u || !ok) return fail(401, 'Email or password is incorrect')
    await endSession(c, db)
    await startSession(c, db, u.id, false)
    return c.json({ user: publicUser(u) })
  })
  /** Forgotten password. The code works once: using it signs every device out and issues a new one. */
  app.post('/auth/recover', limit('auth', 15, 900), async (c) => {
    const input = await body(c, credentials.extend({ code: z.string().max(60) }))
    const hash = await hashPassword(input.password), recoveryCode = newRecoveryCode()
    const u = await db.tx(async (q) => {
      const { rows: [found] } = await q.query<User>('update users set password_hash = $3, recovery_hash = $4 where email = $1 and recovery_hash = $2 returning *', [input.email, recoveryHash(input.code), hash, recoveryHash(recoveryCode)])
      if (!found) return fail(401, 'That email and recovery code don’t match')
      await q.query('delete from sessions where user_id = $1', [found.id])
      return found
    })
    await startSession(c, db, u.id, false)
    return c.json({ user: publicUser(u), recoveryCode })
  })
  app.post('/auth/logout', async (c) => { await endSession(c, db); return c.json({ ok: true }) })
  app.patch('/me', signedIn, async (c) => {
    const input = await body(c, z.object({ skills: skillsSchema.optional(), targetFamily: familySchema.optional() }))
    const { rows: [u] } = await db.query<User>('update users set skills = coalesce($2::text[], skills), target_family = coalesce($3, target_family) where id = $1 returning *', [c.var.user.id, input.skills ?? null, input.targetFamily ?? null])
    return c.json({ user: publicUser(u!) })
  })
  /** Asks for the password again, so an unlocked laptop isn't enough to take over an account. */
  app.post('/me/recovery-code', signedIn, limit('auth', 15, 900), async (c) => {
    const input = await body(c, z.object({ password: z.string().max(200) }))
    const { rows: [u] } = await db.query<{ password_hash: string | null }>('select password_hash from users where id = $1', [c.var.user.id])
    if (!u?.password_hash || !(await checkPassword(input.password, u.password_hash))) fail(401, 'That password is incorrect')
    const recoveryCode = newRecoveryCode()
    await db.query('update users set recovery_hash = $2 where id = $1', [c.var.user.id, recoveryHash(recoveryCode)])
    return c.json({ recoveryCode })
  })
  app.get('/me/export', signedIn, async (c) => {
    const own = async (sql: string) => (await db.query(sql, [c.var.user.id])).rows
    const [applications, history, alerts] = await Promise.all([
      own('select id, title, company, url, stage, notes, created_at, updated_at from applications where user_id = $1 order by id'),
      own('select e.application_id, e.from_stage, e.to_stage, e.at from application_events e join applications a on a.id = e.application_id where a.user_id = $1 order by e.id'),
      own('select name, filters, active, created_at from alerts where user_id = $1 order by id'),
    ])
    c.header('content-disposition', 'attachment; filename="skillradar-data.json"')
    return c.json({ account: publicUser(c.var.user), applications, history, alerts })
  })
  app.delete('/me', signedIn, async (c) => {
    await endSession(c, db)
    await db.query('delete from users where id = $1', [c.var.user.id])
    return c.json({ ok: true })
  })

  // Jobs
  app.get('/catalog', async (c) => { const data = await catalog(db); cached(c); return c.json(data) })
  app.get('/jobs/:id', async (c) => {
    const job = (await getJob(db, parse(idSchema, c.req.param('id')))) ?? fail(404, 'That job is no longer in our records')
    cached(c)
    return c.json(job)
  })

  // Applications
  const APP = `a.id, a.job_id as "jobId", a.title, a.company, a.url, a.stage, a.notes, a.version, a.created_at as "createdAt", a.updated_at as "updatedAt",
    (select j.closed_at is not null from jobs j where j.id = a.job_id) as "jobClosed"`
  app.get('/applications', signedIn, async (c) => {
    const { rows } = await db.query(`select ${APP} from applications a where user_id = $1 order by updated_at desc`, [c.var.user.id])
    // Furthest stage ever reached, so a rejection after an interview still counts as an interview.
    const { rows: reached } = await db.query<{ stage: string; n: number }>(`select e.to_stage as stage, count(distinct a.id)::int as n from applications a join application_events e on e.application_id = a.id
      where a.user_id = $1 group by e.to_stage`, [c.var.user.id])
    return c.json({ applications: rows, reached: Object.fromEntries(reached.map((r) => [r.stage, r.n])) })
  })
  app.post('/applications', signedIn, async (c) => {
    const input = await body(c, z.union([
      z.object({ jobId: idSchema, stage: stageSchema.default('saved') }),
      z.object({ title: z.string().trim().min(1).max(200), company: z.string().trim().min(1).max(120), url: link.optional(), stage: stageSchema.default('applied'), notes: z.string().max(5000).default('') }),
    ]))
    const job = 'jobId' in input ? (await getJob(db, input.jobId)) ?? fail(404, 'That job is no longer in our records') : null
    const v = job ? { title: job.title, company: job.company, url: job.url, notes: '' } : input as { title: string; company: string; url?: string; notes: string }
    const row = await db.tx(async (q) => {
      const { rows: [a] } = await q.query(`insert into applications as a (user_id, job_id, title, company, url, stage, notes) values ($1,$2,$3,$4,$5,$6,$7)
        on conflict (user_id, job_id) do nothing returning ${APP}`, [c.var.user.id, job?.id ?? null, v.title, v.company, v.url ?? null, input.stage, v.notes])
      if (!a) return fail(409, 'You are already tracking that job')
      await q.query('insert into application_events (application_id, to_stage) values ($1, $2)', [a.id, input.stage])
      return a
    })
    return c.json(row, 201)
  })
  app.patch('/applications/:id', signedIn, async (c) => {
    const id = parse(idSchema, c.req.param('id'))
    const input = await body(c, z.object({ version: z.number().int(), stage: stageSchema.optional(), notes: z.string().max(5000).optional() }))
    const row = await db.tx(async (q) => {
      const { rows: [old] } = await q.query('select stage, version from applications where id = $1 and user_id = $2 for update', [id, c.var.user.id])
      if (!old) return fail(404, 'That application no longer exists')
      // Two open tabs must not silently overwrite each other.
      if (old.version !== input.version) return fail(409, 'This application changed in another tab. It has been refreshed.')
      const { rows: [a] } = await q.query(`update applications a set stage = coalesce($2, stage), notes = coalesce($3, notes), version = version + 1, updated_at = now() where id = $1 returning ${APP}`, [id, input.stage ?? null, input.notes ?? null])
      if (input.stage && input.stage !== old.stage) await q.query('insert into application_events (application_id, from_stage, to_stage) values ($1, $2, $3)', [id, old.stage, input.stage])
      return a
    })
    return c.json(row)
  })
  app.get('/applications/:id/events', signedIn, async (c) => {
    const { rows } = await db.query('select e.from_stage as "from", e.to_stage as "to", e.at from application_events e join applications a on a.id = e.application_id where a.id = $1 and a.user_id = $2 order by e.id', [parse(idSchema, c.req.param('id')), c.var.user.id])
    return c.json({ events: rows })
  })
  app.delete('/applications/:id', signedIn, async (c) => {
    const { rows } = await db.query('delete from applications where id = $1 and user_id = $2 returning id', [parse(idSchema, c.req.param('id')), c.var.user.id])
    if (!rows.length) fail(404, 'That application no longer exists')
    return c.json({ ok: true })
  })

  // Alerts
  app.get('/alerts', signedIn, async (c) => {
    const [alerts, notes] = await Promise.all([
      db.query('select id, name, filters, active, created_at as "createdAt" from alerts where user_id = $1 order by id desc', [c.var.user.id]),
      db.query(`select n.id, n.title, n.read_at is not null as read, n.created_at as "createdAt", (select coalesce(json_agg(json_build_object('id', j.id, 'title', j.title, 'company', c.name)), '[]'::json)
        from (select unnest(n.job_ids[1:5]) as id) x join jobs j on j.id = x.id join companies c on c.id = j.company_id) as jobs from notifications n where n.user_id = $1 order by n.id desc limit 30`, [c.var.user.id]),
    ])
    return c.json({ alerts: alerts.rows, notifications: notes.rows })
  })
  app.post('/alerts', signedIn, async (c) => {
    const input = await body(c, z.object({ name: z.string().trim().min(1, 'Name the alert').max(80), filters: filtersSchema.refine((f) => Object.values(f).some(Boolean), 'Choose at least one filter') }))
    const { rows: [n] } = await db.query<{ n: number }>('select count(*)::int as n from alerts where user_id = $1', [c.var.user.id])
    if (n!.n >= 20) fail(409, 'You can keep up to 20 alerts. Delete one first.')
    const { rows } = await db.query('insert into alerts (user_id, name, filters) values ($1, $2, $3::jsonb) returning id, name, filters, active, created_at as "createdAt"', [c.var.user.id, input.name, JSON.stringify(input.filters)])
    return c.json(rows[0], 201)
  })
  app.patch('/alerts/:id', signedIn, async (c) => {
    const { active } = await body(c, z.object({ active: z.boolean() }))
    // Resuming starts from now, instead of delivering everything missed while paused.
    const { rows } = await db.query('update alerts set active = $3, checked_at = case when $3 and not active then now() else checked_at end where id = $1 and user_id = $2 returning id', [parse(idSchema, c.req.param('id')), c.var.user.id, active])
    if (!rows.length) fail(404, 'That alert no longer exists')
    return c.json({ ok: true })
  })
  app.delete('/alerts/:id', signedIn, async (c) => {
    const { rows } = await db.query('delete from alerts where id = $1 and user_id = $2 returning id', [parse(idSchema, c.req.param('id')), c.var.user.id])
    if (!rows.length) fail(404, 'That alert no longer exists')
    return c.json({ ok: true })
  })
  app.post('/notifications/read', signedIn, async (c) => {
    await db.query('update notifications set read_at = now() where user_id = $1 and read_at is null', [c.var.user.id])
    return c.json({ ok: true })
  })
  return app
}
