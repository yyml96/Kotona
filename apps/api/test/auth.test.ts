import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db.ts'
import { alice, app, browser, resetDb } from './helpers.ts'

beforeEach(resetDb)
afterAll(() => db.$disconnect())

describe('sign up', () => {
  it('creates the account and signs the user in', async () => {
    const b = browser()
    const res = await b.post('/api/auth/signup').send(alice).expect(201)

    expect(res.body.user).toMatchObject({ name: 'Alice', email: 'alice@example.com' })
    expect(res.body.user).not.toHaveProperty('passwordHash')
    expect(res.headers['set-cookie']?.[0]).toMatch(/kotona_session=.+; .*HttpOnly/)

    const me = await b.get('/api/auth/me').expect(200)
    expect(me.body.user.email).toBe('alice@example.com')
  })

  it('stores a hash, never the password itself', async () => {
    await browser().post('/api/auth/signup').send(alice).expect(201)
    const row = await db.user.findUniqueOrThrow({ where: { email: alice.email } })
    expect(row.passwordHash).not.toContain(alice.password)
    expect(row.passwordHash).toMatch(/^\$argon2id\$/)
  })

  it('treats email case-insensitively', async () => {
    await browser().post('/api/auth/signup').send(alice).expect(201)
    const res = await browser()
      .post('/api/auth/signup')
      .send({ ...alice, email: 'ALICE@Example.com' })
      .expect(409)
    expect(res.body.fields.email).toBeDefined()
  })

  it('rejects bad input with a message per field', async () => {
    const res = await browser()
      .post('/api/auth/signup')
      .send({ name: '', email: 'not-an-email', password: 'short' })
      .expect(400)
    expect(Object.keys(res.body.fields).sort()).toEqual(['email', 'name', 'password'])
  })
})

describe('log in', () => {
  beforeEach(async () => {
    await browser().post('/api/auth/signup').send(alice).expect(201)
  })

  it('works with the right password', async () => {
    const b = browser()
    await b.post('/api/auth/login').send({ email: alice.email, password: alice.password }).expect(200)
    await b.get('/api/auth/me').expect(200)
  })

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrongPassword = await browser()
      .post('/api/auth/login')
      .send({ email: alice.email, password: 'wrong password!!' })
      .expect(401)
    const unknownEmail = await browser()
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'whatever123' })
      .expect(401)
    expect(wrongPassword.body).toEqual(unknownEmail.body)
  })
})

describe('sessions', () => {
  it('rejects requests without a session', async () => {
    await request(app).get('/api/auth/me').expect(401)
  })

  it('rejects a made-up session cookie', async () => {
    await request(app).get('/api/auth/me').set('Cookie', 'kotona_session=forged').expect(401)
  })

  it('ends the session on logout, even if the old cookie is replayed', async () => {
    const b = browser()
    const signup = await b.post('/api/auth/signup').send(alice).expect(201)
    const oldCookie = signup.headers['set-cookie']![0]!.split(';')[0]!

    await b.post('/api/auth/logout').expect(204)
    await b.get('/api/auth/me').expect(401)
    await request(app).get('/api/auth/me').set('Cookie', oldCookie).expect(401)
  })

  it('rejects an expired session', async () => {
    const b = browser()
    await b.post('/api/auth/signup').send(alice).expect(201)
    await db.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } })
    await b.get('/api/auth/me').expect(401)
    expect(await db.session.count()).toBe(0)
  })
})

describe('errors', () => {
  it('answers malformed JSON with 400', async () => {
    await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{not json')
      .expect(400)
  })

  it('answers unknown API paths with JSON 404', async () => {
    const res = await request(app).get('/api/nope').expect(404)
    expect(res.body.error).toBe('Not found')
  })
})
