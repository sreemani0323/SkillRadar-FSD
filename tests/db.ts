import { randomBytes } from 'node:crypto'
import { connectPglite, connectPostgres, type Db } from '../server/db'

/** Embedded Postgres by default. With TEST_DATABASE_URL, a throwaway database on a real server, using the production driver. */
export async function testDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL
  if (!url) return connectPglite()
  const name = `test_${randomBytes(6).toString('hex')}`
  const admin = await connectPostgres(url)
  await admin.query(`create database ${name}`)
  const target = new URL(url)
  target.pathname = `/${name}`
  const db = await connectPostgres(target.href)
  return { ...db, close: async () => { await db.close(); await admin.query(`drop database ${name}`); await admin.close() } }
}
