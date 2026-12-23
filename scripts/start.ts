import { migrate } from '../server/db'
import { connect } from './connect'
import { serveAll } from './static'

const db = await connect()
await migrate(db)
serveAll(db, Number(process.env.PORT ?? 3000))
