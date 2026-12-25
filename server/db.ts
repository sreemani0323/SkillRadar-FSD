import { readFile, readdir } from 'node:fs/promises'

type Row = Record<string, any>
export interface Queryable { query<T = Row>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> }
export interface Db extends Queryable {
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>
  exec(sql: string): Promise<void>
  close(): Promise<void>
}

/** Production: any Postgres. Kept to a few connections because each serverless instance has its own pool. */
export async function connectPostgres(url: string, timeout?: number): Promise<Db> {
  const { default: pg } = await import('pg')
  const pool = new pg.Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000, ...(timeout ? { query_timeout: timeout } : {}) })
  pool.on('error', (e) => console.error('idle database client failed', e.message))
  return {
    query: (sql, params) => pool.query(sql, params as any[]) as any,
    exec: async (sql) => { await pool.query(sql) },
    close: () => pool.end(),
    async tx(fn) {
      const c = await pool.connect()
      try {
        await c.query('begin')
        const out = await fn({ query: (sql, params) => c.query(sql, params as any[]) as any })
        await c.query('commit')
        return out
      } catch (e) { await c.query('rollback').catch(() => {}); throw e } finally { c.release() }
    },
  }
}

/** Local development and tests: real Postgres compiled to WebAssembly, no install needed. */
export async function connectPglite(dir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite')
  const lite = await PGlite.create(dir ? { dataDir: dir } : {})
  return {
    query: (sql, params) => lite.query(sql, params as any[]) as any,
    exec: async (sql) => { await lite.exec(sql) },
    close: () => lite.close(),
    tx: (fn) => lite.transaction((t) => fn({ query: (sql, params) => t.query(sql, params as any[]) as any })) as any,
  }
}

export async function migrate(db: Db): Promise<string[]> {
  const dir = new URL('./migrations/', import.meta.url)
  // Anything else rejects postings containing ₹, → or emoji, which looks like flaky job boards.
  const { rows: [enc] } = await db.query<{ server_encoding: string }>('show server_encoding')
  if (enc!.server_encoding !== 'UTF8') throw new Error(`The database must use UTF8, but this one uses ${enc!.server_encoding}. Create it with: create database skillradar encoding 'UTF8' template template0`)
  await db.exec('create table if not exists migrations (name text primary key, applied_at timestamptz not null default now())')
  const done = new Set((await db.query<{ name: string }>('select name from migrations')).rows.map((r) => r.name))
  const applied: string[] = []
  for (const name of (await readdir(dir)).filter((f) => f.endsWith('.sql') && !done.has(f)).sort()) {
    const sql = await readFile(new URL(name, dir), 'utf8')
    await db.exec(`begin;\n${sql}\ninsert into migrations (name) values ('${name}');\ncommit;`)
    applied.push(name)
  }
  return applied
}
