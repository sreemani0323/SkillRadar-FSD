import { migrate } from '../server/db'
import { connect } from './connect'

const db = await connect()
const applied = await migrate(db)
console.log(applied.length ? `Applied ${applied.join(', ')}` : 'Database is up to date')
await db.close()
