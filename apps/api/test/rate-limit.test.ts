import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { alice, bob, resetDb } from './helpers.ts'

beforeEach(resetDb)
afterAll(() => db.$disconnect())

const login = (app: ReturnType<typeof createApp>, email: string, password: string) =>
  request(app).post('/api/auth/login').send({ email, password })

describe('login rate limiting', () => {
  it('blocks an email after too many failed attempts from one address', async () => {
    const app = createApp({ loginLimits: { perAccount: 3, perIp: 100 } })
    await request(app).post('/api/auth/signup').send(alice).expect(201)

    for (let i = 0; i < 3; i++) await login(app, alice.email, 'wrong password!!').expect(401)
    const blocked = await login(app, alice.email, 'wrong password!!').expect(429)
    expect(blocked.body.error).toMatch(/too many failed attempts/i)
    expect(blocked.headers['ratelimit-policy']).toBeDefined()

    // Even the right password waits until the window is over.
    await login(app, alice.email, alice.password).expect(429)
    // Other accounts aren't affected (same email in another case counts as the same one).
    await login(app, 'ALICE@example.com', alice.password).expect(429)
    await login(app, 'someone@example.com', 'whatever123').expect(401)
  })

  it("doesn't count successful logins", async () => {
    const app = createApp({ loginLimits: { perAccount: 2, perIp: 100 } })
    await request(app).post('/api/auth/signup').send(alice).expect(201)
    for (let i = 0; i < 5; i++) await login(app, alice.email, alice.password).expect(200)
    await login(app, alice.email, 'wrong password!!').expect(401)
  })

  it('limits one address trying many accounts', async () => {
    const app = createApp({ loginLimits: { perAccount: 100, perIp: 3 } })
    await request(app).post('/api/auth/signup').send(bob).expect(201)
    for (const n of [1, 2, 3]) await login(app, `user${n}@example.com`, 'guess123456').expect(401)
    await login(app, bob.email, 'guess123456').expect(429)
  })
})
