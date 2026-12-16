import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db.ts'
import { alice, app, bob, carol, createHousehold, join, resetDb, signedIn, type SignedIn } from './helpers.ts'

beforeEach(resetDb)
afterAll(() => db.$disconnect())

let a: SignedIn
let b: SignedIn
let id: string
const items = () => `/api/households/${id}/items`

beforeEach(async () => {
  a = await signedIn(alice)
  b = await signedIn(bob)
  id = await createHousehold(a)
  await join(a, b, id)
})

describe('shopping list', () => {
  it('lets any member add, tick, edit and remove items', async () => {
    const added = await b.post(items()).send({ name: ' Milk ', quantity: '2 l' }).expect(201)
    expect(added.body.item).toMatchObject({
      name: 'Milk',
      quantity: '2 l',
      checked: false,
      addedBy: 'Bob',
      checkedBy: null,
    })
    const itemId = added.body.item.id

    const ticked = await a.patch(`${items()}/${itemId}`).send({ checked: true }).expect(200)
    expect(ticked.body.item).toMatchObject({ checked: true, checkedBy: 'Alice' })
    expect(ticked.body.item.updatedAt > added.body.item.updatedAt).toBe(true)

    const edited = await b
      .patch(`${items()}/${itemId}`)
      .send({ name: 'Oat milk', quantity: '' })
      .expect(200)
    // Editing the name keeps the tick, and an empty quantity clears it.
    expect(edited.body.item).toMatchObject({ name: 'Oat milk', quantity: null, checked: true })

    const unticked = await b.patch(`${items()}/${itemId}`).send({ checked: false }).expect(200)
    expect(unticked.body.item).toMatchObject({ checked: false, checkedBy: null })

    await a.delete(`${items()}/${itemId}`).expect(204)
    const list = await a.get(items()).expect(200)
    expect(list.body.items).toEqual([])
  })

  it('lists items oldest first', async () => {
    for (const name of ['Bread', 'Eggs', 'Coffee']) await a.post(items()).send({ name }).expect(201)
    const list = await b.get(items()).expect(200)
    expect(list.body.items.map((i: { name: string }) => i.name)).toEqual(['Bread', 'Eggs', 'Coffee'])
  })

  it('clears only ticked items', async () => {
    const bread = await a.post(items()).send({ name: 'Bread' }).expect(201)
    await a.post(items()).send({ name: 'Eggs' }).expect(201)
    await a.patch(`${items()}/${bread.body.item.id}`).send({ checked: true }).expect(200)

    const res = await b.delete(`${items()}/checked`).expect(200)
    expect(res.body.removed).toBe(1)
    const list = await a.get(items()).expect(200)
    expect(list.body.items.map((i: { name: string }) => i.name)).toEqual(['Eggs'])
  })

  it('checks input', async () => {
    const empty = await a.post(items()).send({ name: '  ' }).expect(400)
    expect(empty.body.fields.name).toBeDefined()
    await a.post(items()).send({ name: 'x'.repeat(81) }).expect(400)

    const milk = await a.post(items()).send({ name: 'Milk' }).expect(201)
    await a.patch(`${items()}/${milk.body.item.id}`).send({}).expect(400)
    await a.patch(`${items()}/${milk.body.item.id}`).send({ checked: 'yes' }).expect(400)
  })

  it('keeps the added-by name null if that account is deleted', async () => {
    await b.post(items()).send({ name: 'Milk' }).expect(201)
    await db.user.delete({ where: { id: b.id } })
    const list = await a.get(items()).expect(200)
    expect(list.body.items[0]).toMatchObject({ name: 'Milk', addedBy: null })
  })
})

describe('shopping list privacy', () => {
  it('answers 404 to outsiders on every item route', async () => {
    const c = await signedIn(carol)
    const milk = await a.post(items()).send({ name: 'Milk' }).expect(201)
    const itemId = milk.body.item.id

    const attempts = [
      c.get(items()),
      c.post(items()).send({ name: 'Free beer' }),
      c.patch(`${items()}/${itemId}`).send({ checked: true }),
      c.delete(`${items()}/${itemId}`),
      c.delete(`${items()}/checked`),
    ]
    for (const [i, attempt] of attempts.entries()) {
      expect((await attempt).status, `attempt ${i}`).toBe(404)
    }
    const row = await db.shoppingItem.findUniqueOrThrow({ where: { id: itemId } })
    expect(row.checkedAt).toBeNull()
    expect(await db.shoppingItem.count()).toBe(1)
  })

  it("can't reach another household's item through your own household", async () => {
    const c = await signedIn(carol)
    const theirs = await createHousehold(c, "Carol's place")
    const secret = await c.post(`/api/households/${theirs}/items`).send({ name: 'Secret' }).expect(201)
    const itemId = secret.body.item.id

    await a.patch(`${items()}/${itemId}`).send({ name: 'Mine' }).expect(404)
    await a.delete(`${items()}/${itemId}`).expect(404)
    const row = await db.shoppingItem.findUniqueOrThrow({ where: { id: itemId } })
    expect(row.name).toBe('Secret')
  })

  it('requires sign-in', async () => {
    await request(app).get(items()).expect(401)
  })
})
