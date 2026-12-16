import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { formatDay } from '../src/chores.ts'
import { db } from '../src/db.ts'
import { alice, bob, carol, createHousehold, join, resetDb, signedIn, type SignedIn } from './helpers.ts'

beforeEach(resetDb)
afterAll(() => db.$disconnect())

let a: SignedIn
let b: SignedIn
let c: SignedIn
let id: string
const chores = (household = id) => `/api/households/${household}/chores`
const today = () => formatDay(new Date())
const daysFromToday = (n: number) => formatDay(new Date(Date.now() + n * 86_400_000))

type ChoreBody = { id: string; turn: number; assignee: { name: string } | null; rotation: { name: string }[] }
const names = (chore: ChoreBody) => chore.rotation.map((p) => p.name)

beforeEach(async () => {
  a = await signedIn(alice)
  b = await signedIn(bob)
  c = await signedIn(carol)
  id = await createHousehold(a)
  await join(a, b, id)
  await join(a, c, id)
})

/** A weekly chore rotating Alice → Bob → Carol, due today. */
async function bins(by: SignedIn = a) {
  const res = await by
    .post(chores())
    .send({ title: 'Take out the bins', intervalDays: 7, dueOn: today(), participantIds: [a.id, b.id, c.id] })
    .expect(201)
  return res.body.chore as ChoreBody
}

const complete = (user: SignedIn, chore: { id: string; turn: number }, completedOn = today()) =>
  user.post(`${chores()}/${chore.id}/complete`).send({ turn: chore.turn, completedOn })

describe('chores', () => {
  it('creates a chore with the first person in the list starting', async () => {
    const chore = await bins(b)
    expect(chore).toMatchObject({
      title: 'Take out the bins',
      intervalDays: 7,
      dueOn: today(),
      turn: 0,
      assignee: { id: a.id, name: 'Alice' },
      lastDone: null,
    })
    expect(names(chore)).toEqual(['Alice', 'Bob', 'Carol'])
  })

  it('lists chores soonest due first', async () => {
    for (const [title, due] of [['Later', 5], ['Overdue', -2], ['Soon', 1]] as const) {
      await a.post(chores()).send({ title, intervalDays: 7, dueOn: daysFromToday(due), participantIds: [a.id] })
    }
    const list = await b.get(chores()).expect(200)
    expect(list.body.chores.map((ch: { title: string }) => ch.title)).toEqual(['Overdue', 'Soon', 'Later'])
  })

  it('rotates round everyone, counting the next due date from the day it was done', async () => {
    let chore = await bins()
    const order = []
    for (const user of [a, b, c]) {
      const res = await complete(user, chore).expect(200)
      chore = res.body.chore
      order.push(chore.assignee!.name)
    }
    expect(order).toEqual(['Bob', 'Carol', 'Alice'])
    expect(chore).toMatchObject({ turn: 3, dueOn: daysFromToday(7), lastDone: { by: 'Carol', on: today() } })
    expect(await db.choreCompletion.count()).toBe(3)
  })

  it("moves the rotation on from the assignee when someone covers for them", async () => {
    const chore = await bins() // Alice's turn
    const res = await complete(c, chore).expect(200)
    // Carol did Alice's turn: it's Bob's turn next, and Carol keeps her own.
    expect(res.body.chore).toMatchObject({ assignee: { name: 'Bob' }, lastDone: { by: 'Carol' } })
  })

  it('refuses a second Done for the same turn', async () => {
    const chore = await bins()
    await complete(a, chore).expect(200)
    const again = await complete(b, chore).expect(409)
    expect(again.body.error).toBe('Someone has already marked this done')
    const list = await a.get(chores()).expect(200)
    expect(list.body.chores[0]).toMatchObject({ turn: 1, assignee: { name: 'Bob' } })
  })

  it('counts only one of two Dones pressed at the same moment', async () => {
    const chore = await bins()
    const results = await Promise.all([complete(a, chore), complete(b, chore), complete(c, chore)])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409])
    expect(await db.choreCompletion.count()).toBe(1)
  })

  it("refuses a completion date that isn't today", async () => {
    const chore = await bins()
    const res = await complete(a, chore, daysFromToday(-5)).expect(400)
    expect(res.body.fields.completedOn).toBeDefined()
  })

  it('edits a chore, passing the turn on if its person leaves the rotation', async () => {
    const chore = await bins() // Alice's turn
    const renamed = await b
      .patch(`${chores()}/${chore.id}`)
      .send({ title: 'Bins and recycling', intervalDays: 3, dueOn: daysFromToday(2) })
      .expect(200)
    expect(renamed.body.chore).toMatchObject({
      title: 'Bins and recycling',
      intervalDays: 3,
      dueOn: daysFromToday(2),
      assignee: { name: 'Alice' },
    })

    const reordered = await b.patch(`${chores()}/${chore.id}`).send({ participantIds: [c.id, a.id] }).expect(200)
    expect(reordered.body.chore.assignee.name).toBe('Alice') // still in, still her turn
    expect(names(reordered.body.chore)).toEqual(['Carol', 'Alice'])

    const without = await b.patch(`${chores()}/${chore.id}`).send({ participantIds: [b.id, c.id] }).expect(200)
    // Alice is out; after her in the old order [Carol, Alice] comes Carol.
    expect(without.body.chore.assignee.name).toBe('Carol')
  })

  it('deletes a chore', async () => {
    const chore = await bins()
    await c.delete(`${chores()}/${chore.id}`).expect(204)
    await c.delete(`${chores()}/${chore.id}`).expect(404)
    expect((await a.get(chores()).expect(200)).body.chores).toEqual([])
  })

  it('checks input', async () => {
    const valid = { title: 'Hoover', intervalDays: 7, dueOn: today(), participantIds: [a.id] }
    const bad = async (patch: object, field: string) => {
      const res = await a.post(chores()).send({ ...valid, ...patch }).expect(400)
      expect(res.body.fields[field]).toBeDefined()
    }
    await bad({ title: ' ' }, 'title')
    await bad({ intervalDays: 0 }, 'intervalDays')
    await bad({ intervalDays: 1.5 }, 'intervalDays')
    await bad({ dueOn: '2026-02-30' }, 'dueOn')
    await bad({ participantIds: [] }, 'participantIds')
    await bad({ participantIds: [a.id, a.id] }, 'participantIds')

    const chore = await bins()
    await a.patch(`${chores()}/${chore.id}`).send({}).expect(400)
    await a.post(`${chores()}/${chore.id}/complete`).send({ completedOn: today() }).expect(400)
  })
})

describe('chores and membership', () => {
  it('only lets members of the household take part', async () => {
    const dave = await signedIn({ name: 'Dave', email: 'dave@example.com', password: 'dave password 123' })
    const res = await a
      .post(chores())
      .send({ title: 'Hoover', intervalDays: 7, dueOn: today(), participantIds: [a.id, dave.id] })
      .expect(400)
    expect(res.body.fields.participantIds).toMatch(/member/)

    const chore = await bins()
    await a.patch(`${chores()}/${chore.id}`).send({ participantIds: [dave.id] }).expect(400)
  })

  it('hides chores from outsiders, with the same 404 as a missing household', async () => {
    const chore = await bins()
    const dave = await signedIn({ name: 'Dave', email: 'dave@example.com', password: 'dave password 123' })
    await dave.get(chores()).expect(404)
    await dave.post(chores()).send({ title: 'x', intervalDays: 1, dueOn: today(), participantIds: [dave.id] }).expect(404)
    await dave.patch(`${chores()}/${chore.id}`).send({ title: 'Mine now' }).expect(404)
    await complete(dave, chore).expect(404)
    await dave.delete(`${chores()}/${chore.id}`).expect(404)
    const list = await a.get(chores()).expect(200)
    expect(list.body.chores[0]).toMatchObject({ title: 'Take out the bins', turn: 0 })
  })

  it("won't reach another household's chore through your own household", async () => {
    const dave = await signedIn({ name: 'Dave', email: 'dave@example.com', password: 'dave password 123' })
    const theirs = await createHousehold(dave, 'Dave’s place')
    const res = await dave
      .post(chores(theirs))
      .send({ title: 'Water plants', intervalDays: 2, dueOn: today(), participantIds: [dave.id] })
      .expect(201)
    const choreId = res.body.chore.id

    await a.patch(`${chores()}/${choreId}`).send({ title: 'Hijacked' }).expect(404)
    await a.post(`${chores()}/${choreId}/complete`).send({ turn: 0, completedOn: today() }).expect(404)
    await a.delete(`${chores()}/${choreId}`).expect(404)
    expect(await db.chore.findUnique({ where: { id: choreId } })).toMatchObject({ title: 'Water plants', turn: 0 })
  })

  it('passes on the turn of someone who leaves, and drops them from the rotation', async () => {
    let chore = await bins()
    chore = (await complete(a, chore).expect(200)).body.chore // Bob's turn
    await b.delete(`/api/households/${id}/members/${b.id}`).expect(204)

    const list = await a.get(chores()).expect(200)
    expect(list.body.chores[0].assignee.name).toBe('Carol')
    expect(names(list.body.chores[0])).toEqual(['Alice', 'Carol'])
  })

  it('leaves nobody in charge when the only person in a rotation is removed', async () => {
    await a.post(chores()).send({ title: 'Feed the cat', intervalDays: 1, dueOn: today(), participantIds: [c.id] })
    await a.delete(`/api/households/${id}/members/${c.id}`).expect(204)
    const [chore] = (await a.get(chores()).expect(200)).body.chores
    expect(chore).toMatchObject({ assignee: null, rotation: [] })
    // It can still be done, and a new rotation puts someone in charge again.
    await complete(a, chore).expect(200)
    const fixed = await a.patch(`${chores()}/${chore.id}`).send({ participantIds: [b.id] }).expect(200)
    expect(fixed.body.chore.assignee.name).toBe('Bob')
  })

  it('keeps the history when the person who did a chore deletes their account', async () => {
    const chore = await bins()
    await complete(b, chore).expect(200)
    await db.user.delete({ where: { id: b.id } })
    const [after] = (await a.get(chores()).expect(200)).body.chores
    expect(after.lastDone).toEqual({ by: null, on: today() })
  })
})
