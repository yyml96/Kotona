import request from 'supertest'
import { createApp } from '../src/app.ts'
import { db } from '../src/db.ts'

export const app = createApp()

/** Empty every table, so each test starts from a clean database. */
export async function resetDb() {
  await db.$executeRawUnsafe('TRUNCATE "Invite", "Membership", "Household", "Session", "User" CASCADE')
}

/** A supertest "agent" keeps cookies between requests, like a browser. */
export const browser = () => request.agent(app)

export const alice = { name: 'Alice', email: 'alice@example.com', password: 'correct horse battery' }
export const bob = { name: 'Bob', email: 'bob@example.com', password: 'bob password 123' }
export const carol = { name: 'Carol', email: 'carol@example.com', password: 'carol password 123' }

/** Sign up a user and return a browser that stays signed in as them, plus their id. */
export async function signedIn(user: typeof alice) {
  const b = browser()
  const res = await b.post('/api/auth/signup').send(user).expect(201)
  return Object.assign(b, { id: res.body.user.id as string })
}
export type SignedIn = Awaited<ReturnType<typeof signedIn>>

/** Create a household as `owner` and return its id. */
export async function createHousehold(owner: SignedIn, name = 'Flat 4B') {
  const res = await owner.post('/api/households').send({ name }).expect(201)
  return res.body.household.id as string
}

/** Make an invite as `admin` and accept it as `joiner`. */
export async function join(admin: SignedIn, joiner: SignedIn, householdId: string) {
  const res = await admin.post(`/api/households/${householdId}/invites`).expect(201)
  await joiner.post(`/api/invites/${res.body.token}/accept`).expect(201)
}
