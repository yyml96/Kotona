import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db.ts'
import {
  alice,
  app,
  bob,
  carol,
  createHousehold,
  join,
  resetDb,
  signedIn,
  type SignedIn,
} from './helpers.ts'

beforeEach(resetDb)
afterAll(() => db.$disconnect())

describe('creating and listing households', () => {
  it('makes the creator an admin and lists the household', async () => {
    const a = await signedIn(alice)
    const id = await createHousehold(a, '  Flat 4B  ')

    const list = await a.get('/api/households').expect(200)
    expect(list.body.households).toEqual([{ id, name: 'Flat 4B', myRole: 'ADMIN', memberCount: 1 }])

    const detail = await a.get(`/api/households/${id}`).expect(200)
    expect(detail.body.household.members).toMatchObject([{ name: 'Alice', role: 'ADMIN' }])
  })

  it('requires a name', async () => {
    const a = await signedIn(alice)
    const res = await a.post('/api/households').send({ name: '   ' }).expect(400)
    expect(res.body.fields.name).toBeDefined()
  })

  it('requires sign-in', async () => {
    await request(app).get('/api/households').expect(401)
    await request(app).post('/api/households').send({ name: 'x' }).expect(401)
  })
})

describe('keeping households private', () => {
  let a: SignedIn
  let b: SignedIn
  let id: string

  beforeEach(async () => {
    a = await signedIn(alice)
    b = await signedIn(bob)
    id = await createHousehold(a)
  })

  it("doesn't list other people's households", async () => {
    const res = await b.get('/api/households').expect(200)
    expect(res.body.households).toEqual([])
  })

  it('answers 404 to outsiders on every household route', async () => {
    const someone = '00000000-0000-4000-8000-000000000000'
    const attempts = [
      b.get(`/api/households/${id}`),
      b.patch(`/api/households/${id}`).send({ name: 'Mine now' }),
      b.delete(`/api/households/${id}`),
      b.get(`/api/households/${id}/invites`),
      b.post(`/api/households/${id}/invites`),
      b.delete(`/api/households/${id}/invites/${someone}`),
      b.patch(`/api/households/${id}/members/${a.id}`).send({ role: 'MEMBER' }),
      b.delete(`/api/households/${id}/members/${a.id}`),
    ]
    for (const [i, attempt] of attempts.entries()) {
      expect((await attempt).status, `attempt ${i}`).toBe(404)
    }
    // Nothing changed.
    const household = await db.household.findUniqueOrThrow({ where: { id } })
    expect(household.name).toBe('Flat 4B')
    expect(await db.membership.count({ where: { householdId: id } })).toBe(1)
  })

  it('answers 404 for an id that is not a UUID', async () => {
    await a.get('/api/households/not-a-uuid').expect(404)
  })

  it("can't revoke another household's invite by id", async () => {
    const theirs = await createHousehold(b, "Bob's place")
    const invite = await b.post(`/api/households/${theirs}/invites`).expect(201)
    await a.delete(`/api/households/${id}/invites/${invite.body.invite.id}`).expect(404)
    expect(await db.invite.count()).toBe(1)
  })
})

describe('invite links', () => {
  let a: SignedIn
  let b: SignedIn
  let id: string

  beforeEach(async () => {
    a = await signedIn(alice)
    b = await signedIn(bob)
    id = await createHousehold(a)
  })

  it('lets someone preview and join with the link', async () => {
    const created = await a.post(`/api/households/${id}/invites`).expect(201)
    const { token } = created.body

    // Signed out: can see what it is, but not join.
    const preview = await request(app).get(`/api/invites/${token}`).expect(200)
    expect(preview.body.invite).toEqual({
      householdId: id,
      householdName: 'Flat 4B',
      invitedBy: 'Alice',
      memberCount: 1,
    })
    await request(app).post(`/api/invites/${token}/accept`).expect(401)

    const signedInPreview = await b.get(`/api/invites/${token}`).expect(200)
    expect(signedInPreview.body.invite.alreadyMember).toBe(false)

    await b.post(`/api/invites/${token}/accept`).expect(201)
    const detail = await b.get(`/api/households/${id}`).expect(200)
    expect(detail.body.household.myRole).toBe('MEMBER')
    expect(detail.body.household.members).toHaveLength(2)

    // Joining again is harmless.
    await b.post(`/api/invites/${token}/accept`).expect(200)
    expect(await db.membership.count({ where: { householdId: id } })).toBe(2)
  })

  it('stores only a hash of the token', async () => {
    const created = await a.post(`/api/households/${id}/invites`).expect(201)
    const row = await db.invite.findFirstOrThrow()
    expect(row.tokenHash).not.toBe(created.body.token)
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('rejects made-up, expired and revoked links', async () => {
    await b.get('/api/invites/made-up').expect(404)

    const expired = await a.post(`/api/households/${id}/invites`).expect(201)
    await db.invite.update({
      where: { id: expired.body.invite.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    })
    await b.post(`/api/invites/${expired.body.token}/accept`).expect(404)

    const revoked = await a.post(`/api/households/${id}/invites`).expect(201)
    const list = await a.get(`/api/households/${id}/invites`).expect(200)
    expect(list.body.invites.map((i: { id: string }) => i.id)).toEqual([revoked.body.invite.id])
    await a.delete(`/api/households/${id}/invites/${revoked.body.invite.id}`).expect(204)
    await b.post(`/api/invites/${revoked.body.token}/accept`).expect(404)

    expect(await db.membership.count({ where: { householdId: id } })).toBe(1)
  })

  it('only admins can create, list or revoke invites', async () => {
    await join(a, b, id)
    await b.post(`/api/households/${id}/invites`).expect(403)
    await b.get(`/api/households/${id}/invites`).expect(403)
  })
})

describe('roles', () => {
  let a: SignedIn
  let b: SignedIn
  let c: SignedIn
  let id: string

  beforeEach(async () => {
    a = await signedIn(alice)
    b = await signedIn(bob)
    c = await signedIn(carol)
    id = await createHousehold(a)
    await join(a, b, id)
    await join(a, c, id)
  })

  it('members can see the household but not manage it', async () => {
    await b.get(`/api/households/${id}`).expect(200)
    await b.patch(`/api/households/${id}`).send({ name: 'Bob rules' }).expect(403)
    await b.delete(`/api/households/${id}`).expect(403)
    await b.patch(`/api/households/${id}/members/${c.id}`).send({ role: 'ADMIN' }).expect(403)
    await b.delete(`/api/households/${id}/members/${c.id}`).expect(403)
  })

  it('admins can rename, promote and remove', async () => {
    await a.patch(`/api/households/${id}`).send({ name: 'Flat 5C' }).expect(200)
    await a.patch(`/api/households/${id}/members/${b.id}`).send({ role: 'ADMIN' }).expect(204)
    // Bob is an admin now, so he can remove Carol.
    await b.delete(`/api/households/${id}/members/${c.id}`).expect(204)
    await c.get(`/api/households/${id}`).expect(404)

    const detail = await a.get(`/api/households/${id}`).expect(200)
    expect(detail.body.household.name).toBe('Flat 5C')
    expect(detail.body.household.members.map((m: { name: string; role: string }) => [m.name, m.role]))
      .toEqual([['Alice', 'ADMIN'], ['Bob', 'ADMIN']])
  })

  it('rejects an unknown role', async () => {
    await a.patch(`/api/households/${id}/members/${b.id}`).send({ role: 'OWNER' }).expect(400)
  })

  it('never leaves a household without an admin', async () => {
    await a.patch(`/api/households/${id}/members/${a.id}`).send({ role: 'MEMBER' }).expect(409)
    await a.delete(`/api/households/${id}/members/${a.id}`).expect(409)

    // With a second admin, Alice can step down or leave.
    await a.patch(`/api/households/${id}/members/${b.id}`).send({ role: 'ADMIN' }).expect(204)
    await a.delete(`/api/households/${id}/members/${a.id}`).expect(204)
    await a.get(`/api/households/${id}`).expect(404)
  })

  it('keeps one admin even when two demote each other at once', async () => {
    await a.patch(`/api/households/${id}/members/${b.id}`).send({ role: 'ADMIN' }).expect(204)
    const [one, two] = await Promise.all([
      a.patch(`/api/households/${id}/members/${b.id}`).send({ role: 'MEMBER' }),
      b.patch(`/api/households/${id}/members/${a.id}`).send({ role: 'MEMBER' }),
    ])
    expect([one.status, two.status].sort()).toEqual([204, 409])
    expect(await db.membership.count({ where: { householdId: id, role: 'ADMIN' } })).toBe(1)
  })

  it('members can leave', async () => {
    await c.delete(`/api/households/${id}/members/${c.id}`).expect(204)
    const list = await c.get('/api/households').expect(200)
    expect(list.body.households).toEqual([])
  })
})

describe('deleting', () => {
  it('deletes the household when the last person leaves', async () => {
    const a = await signedIn(alice)
    const id = await createHousehold(a)
    await a.delete(`/api/households/${id}/members/${a.id}`).expect(204)
    expect(await db.household.count()).toBe(0)
  })

  it('lets an admin delete the household with its members and invites', async () => {
    const a = await signedIn(alice)
    const b = await signedIn(bob)
    const id = await createHousehold(a)
    await join(a, b, id)
    await a.post(`/api/households/${id}/invites`).expect(201)

    await a.delete(`/api/households/${id}`).expect(204)
    expect(await db.membership.count()).toBe(0)
    expect(await db.invite.count()).toBe(0)
    await b.get(`/api/households/${id}`).expect(404)
  })
})
