import { mkdir } from 'node:fs/promises'
import { connectPglite, connectPostgres, type Db } from '../server/db'

/** DATABASE_URL if set, otherwise an embedded database in .data/. */
export async function connect(): Promise<Db> {
  if (process.env.DATABASE_URL) return connectPostgres(process.env.DATABASE_URL)
  if (process.env.CI) throw new Error('DATABASE_URL is not set. Add it as a repository secret.')
  await mkdir('.data', { recursive: true })
  return connectPglite('.data/pg')
}
