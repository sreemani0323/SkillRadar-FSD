import { createHash, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { Queryable } from './db'

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>
const COST = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const COOKIE = 'sr_session'
const MEMBER_DAYS = 30
const GUEST_DAYS = 30

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return `${salt.toString('base64')}.${(await scrypt(password, salt, 32, COST)).toString('base64')}`
}
export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split('.').map((p) => Buffer.from(p, 'base64'))
  return timingSafeEqual(await scrypt(password, salt!, 32, COST), hash!)
}
/** Compared against when an email isn't registered, so both failures take the same time. */
let decoy: Promise<string> | undefined
export const decoyHash = () => (decoy ??= hashPassword(randomBytes(16).toString('hex')))

export interface User { id: string; email: string | null; name: string; skills: string[]; target_family: string }
export const publicUser = (u: User) => ({ name: u.name, email: u.email, guest: u.email === null, skills: u.skills, targetFamily: u.target_family })

// Only a hash is stored: a leaked sessions table can't be replayed as cookies.
const digest = (token: string) => createHash('sha256').update(token).digest('hex')
const secure = (c: Context) => new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https'

export async function startSession(c: Context, q: Queryable, userId: string, guest: boolean) {
  const token = randomBytes(32).toString('base64url')
  const seconds = (guest ? GUEST_DAYS : MEMBER_DAYS) * 86_400
  await q.query('insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)', [digest(token), userId, new Date(Date.now() + seconds * 1000)])
  setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: secure(c), path: '/', maxAge: seconds })
}
/** Someone who keeps coming back stays signed in: past the halfway mark, the session starts over. */
export async function renewSession(c: Context, q: Queryable, guest: boolean) {
  const token = getCookie(c, COOKIE)
  const seconds = (guest ? GUEST_DAYS : MEMBER_DAYS) * 86_400
  if (!token) return
  const { rows } = await q.query("update sessions set expires_at = now() + make_interval(secs => $2) where token_hash = $1 and expires_at < now() + make_interval(secs => $2::float / 2) returning 1", [digest(token), seconds])
  if (rows.length) setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: secure(c), path: '/', maxAge: seconds })
}

// No 0/O or 1/I/L, because people copy these by hand. 20 characters from 31 is about 99 bits, so a fast hash is enough.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
export const newRecoveryCode = () => Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-')
export const recoveryHash = (code: string) => digest(`recovery:${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`)

export async function endSession(c: Context, q: Queryable) {
  const token = getCookie(c, COOKIE)
  if (token) await q.query('delete from sessions where token_hash = $1', [digest(token)])
  deleteCookie(c, COOKIE, { path: '/' })
}
export async function currentUser(c: Context, q: Queryable): Promise<User | null> {
  const token = getCookie(c, COOKIE)
  if (!token) return null
  const { rows } = await q.query<User>(`select u.id, u.email, u.name, u.skills, u.target_family from sessions s join users u on u.id = s.user_id
    where s.token_hash = $1 and s.expires_at > now()`, [digest(token)])
  return rows[0] ?? null
}
