import request from 'supertest'
import { createApp } from '../src/app.ts'
import { db } from '../src/db.ts'

export const app = createApp()

/** Empty every table, so each test starts from a clean database. */
export async function resetDb() {
  await db.$executeRawUnsafe('TRUNCATE "Session", "User" CASCADE')
}

/** A supertest "agent" keeps cookies between requests, like a browser. */
export const browser = () => request.agent(app)

export const alice = { name: 'Alice', email: 'alice@example.com', password: 'correct horse battery' }
