import { connectPglite, migrate } from '../server/db'
import { ingest } from '../server/ingest/run'
import { serveAll } from '../scripts/static'
import { BOARDS, fakeInternet } from '../tests/fixtures'

// The built app over made-up jobs, so these tests don't depend on what's hiring today.
const db = await connectPglite()
await migrate(db)
await ingest(db, { boards: BOARDS, fetcher: fakeInternet().fetcher })
// Every test comes from one address, so the real sign-up limits would trip.
await db.exec('create function no_limit() returns trigger language plpgsql as $$ begin new.hits := 1; return new; end $$; create trigger no_limit before update on rate_limits for each row execute function no_limit()')
serveAll(db, 4173)
