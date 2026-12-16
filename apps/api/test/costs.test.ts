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
const costs = (household = id) => `/api/households/${household}/costs`
const today = () => formatDay(new Date())
const dave = { name: 'Dave', email: 'dave@example.com', password: 'dave password 123' }

beforeEach(async () => {
  a = await signedIn(alice)
  b = await signedIn(bob)
  c = await signedIn(carol)
  id = await createHousehold(a)
  await join(a, b, id)
  await join(a, c, id)
})

type Costs = {
  balances: { person: { name: string }; cents: number }[]
  settleUp: { from: { id: string; name: string }; to: { id: string; name: string }; cents: number }[]
  expenses: { id: string; description: string; shares: { person: { name: string }; amountCents: number }[] }[]
  payments: { id: string }[]
}

const getCosts = async (user: SignedIn = a) => (await user.get(costs()).expect(200)).body as Costs
/** Balances by first name, e.g. { Alice: 666, Bob: -333 }. */
const balancesOf = (body: Costs) => Object.fromEntries(body.balances.map((x) => [x.person.name, x.cents]))

const expense = (by: SignedIn, amountCents: number, paidBy: SignedIn, between: SignedIn[], description = 'Groceries') =>
  by.post(`${costs()}/expenses`).send({
    description,
    amountCents,
    paidById: paidBy.id,
    splitBetween: between.map((u) => u.id),
    spentOn: today(),
  })

const pay = (by: SignedIn, from: SignedIn | string, to: SignedIn | string, amountCents: number) =>
  by.post(`${costs()}/payments`).send({
    fromId: typeof from === 'string' ? from : from.id,
    toId: typeof to === 'string' ? to : to.id,
    amountCents,
    paidOn: today(),
  })

describe('expenses and balances', () => {
  it('starts everyone at zero, with nothing to settle', async () => {
    const body = await getCosts(b)
    expect(balancesOf(body)).toEqual({ Alice: 0, Bob: 0, Carol: 0 })
    expect(body.settleUp).toEqual([])
  })

  it('splits evenly to the cent, giving the odd cents to the first people', async () => {
    const res = await expense(b, 1000, a, [a, b, c]).expect(201)
    expect(res.body.expense).toMatchObject({ description: 'Groceries', amountCents: 1000, paidBy: { name: 'Alice' }, addedBy: 'Bob' })
    expect(res.body.expense.shares.map((s: { amountCents: number }) => s.amountCents)).toEqual([334, 333, 333])

    // Alice paid €10 and her share is €3.34.
    expect(balancesOf(await getCosts())).toEqual({ Alice: 666, Bob: -333, Carol: -333 })
  })

  it('lets the payer leave themselves out of the split', async () => {
    await expense(a, 2000, a, [b, c], 'Birthday cake for Alice').expect(201)
    expect(balancesOf(await getCosts())).toEqual({ Alice: 2000, Bob: -1000, Carol: -1000 })
  })

  it('suggests payments that settle everyone, and recording them does', async () => {
    await expense(a, 9000, a, [a, b, c], 'Electricity').expect(201)
    await expense(b, 3000, b, [a, b, c], 'Cleaning stuff').expect(201)
    // Alice paid €90 and her shares are €30 + €10; Bob paid €30 and owes €40.
    const before = await getCosts()
    expect(balancesOf(before)).toEqual({ Alice: 5000, Bob: -1000, Carol: -4000 })
    expect(before.settleUp.map((t) => [t.from.name, t.to.name, t.cents])).toEqual([
      ['Carol', 'Alice', 4000],
      ['Bob', 'Alice', 1000],
    ])

    for (const t of before.settleUp) await pay(c, t.from.id, t.to.id, t.cents).expect(201)
    const after = await getCosts()
    expect(balancesOf(after)).toEqual({ Alice: 0, Bob: 0, Carol: 0 })
    expect(after.settleUp).toEqual([])
    expect(after.payments).toHaveLength(2)
  })

  it('lists the newest expenses first', async () => {
    for (const description of ['Bread', 'Milk', 'Coffee']) await expense(a, 300, a, [a, b], description).expect(201)
    const body = await getCosts(c)
    expect(body.expenses.map((e) => e.description)).toEqual(['Coffee', 'Milk', 'Bread'])
  })

  it('undoes an expense or payment when it is deleted', async () => {
    const e = await expense(a, 600, a, [a, b, c]).expect(201)
    const p = await pay(b, b, a, 200).expect(201)
    await c.delete(`${costs()}/payments/${p.body.payment.id}`).expect(204)
    await c.delete(`${costs()}/expenses/${e.body.expense.id}`).expect(204)
    await c.delete(`${costs()}/expenses/${e.body.expense.id}`).expect(404)
    const body = await getCosts()
    expect(balancesOf(body)).toEqual({ Alice: 0, Bob: 0, Carol: 0 })
    expect(body.expenses).toEqual([])
  })

  it('checks input', async () => {
    const valid = { description: 'Pizza', amountCents: 1500, paidById: a.id, splitBetween: [a.id, b.id], spentOn: today() }
    const bad = async (patch: object, field: string) => {
      const res = await a.post(`${costs()}/expenses`).send({ ...valid, ...patch }).expect(400)
      expect(res.body.fields[field]).toBeDefined()
    }
    await bad({ description: ' ' }, 'description')
    await bad({ amountCents: 0 }, 'amountCents')
    await bad({ amountCents: -500 }, 'amountCents')
    await bad({ amountCents: 12.5 }, 'amountCents')
    await bad({ amountCents: '1500' }, 'amountCents')
    await bad({ amountCents: 100_000_001 }, 'amountCents')
    await bad({ splitBetween: [] }, 'splitBetween')
    await bad({ splitBetween: [a.id, a.id] }, 'splitBetween')
    await bad({ spentOn: 'yesterday' }, 'spentOn')

    const self = await pay(a, a, a, 100).expect(400)
    expect(self.body.fields.toId).toBeDefined()
    await pay(a, b, a, 0).expect(400)
  })
})

describe('costs and membership', () => {
  it('only involves members of the household', async () => {
    const d = await signedIn(dave)
    const paid = await expense(a, 1000, d, [a, b]).expect(400)
    expect(paid.body.fields.paidById).toBeDefined()
    const split = await expense(a, 1000, a, [a, d]).expect(400)
    expect(split.body.fields.splitBetween).toBeDefined()
    await pay(a, d, a, 500).expect(400)
    await pay(a, a, d, 500).expect(400)
    expect(await db.expense.count()).toBe(0)
  })

  it('hides costs from outsiders, with the same 404 as a missing household', async () => {
    const e = await expense(a, 1000, a, [a, b]).expect(201)
    const p = await pay(b, b, a, 500).expect(201)
    const d = await signedIn(dave)
    await d.get(costs()).expect(404)
    await expense(d, 1000, d, [d]).expect(404)
    await pay(d, a, b, 100).expect(404)
    await d.delete(`${costs()}/expenses/${e.body.expense.id}`).expect(404)
    await d.delete(`${costs()}/payments/${p.body.payment.id}`).expect(404)
    expect(await db.expense.count()).toBe(1)
    expect(await db.payment.count()).toBe(1)
  })

  it("won't delete another household's expense through your own household", async () => {
    const d = await signedIn(dave)
    const theirs = await createHousehold(d, 'Dave’s place')
    const res = await d
      .post(`${costs(theirs)}/expenses`)
      .send({ description: 'Rent', amountCents: 50000, paidById: d.id, splitBetween: [d.id], spentOn: today() })
      .expect(201)
    await a.delete(`${costs()}/expenses/${res.body.expense.id}`).expect(404)
    expect(await db.expense.count()).toBe(1)
  })

  it("won't let anyone leave, or be removed, until they are settled up", async () => {
    await expense(a, 1200, a, [a, b, c]).expect(201) // Bob and Carol owe €4 each

    const leave = await b.delete(`/api/households/${id}/members/${b.id}`).expect(409)
    expect(leave.body.error).toBe('Settle up first: You owe €4.00.')
    const remove = await a.delete(`/api/households/${id}/members/${c.id}`).expect(409)
    expect(remove.body.error).toBe('Settle up first: Carol owes €4.00.')

    await pay(b, b, a, 400).expect(201)
    await b.delete(`/api/households/${id}/members/${b.id}`).expect(204)
    expect(balancesOf(await getCosts())).toEqual({ Alice: 400, Carol: -400 })
  })

  it("keeps the history of someone who left, and won't let it be deleted", async () => {
    const e = await expense(a, 1000, a, [a, b]).expect(201)
    const p = await pay(b, b, a, 500).expect(201)
    await b.delete(`/api/households/${id}/members/${b.id}`).expect(204)

    const body = await getCosts()
    expect(body.expenses[0]!.shares.map((s) => s.person.name)).toEqual(['Alice', 'Bob'])
    // Deleting either would leave Bob owing or owed money after he's gone.
    const res = await a.delete(`${costs()}/expenses/${e.body.expense.id}`).expect(409)
    expect(res.body.error).toBe("Bob has left the household, so this can't be deleted any more")
    await a.delete(`${costs()}/payments/${p.body.payment.id}`).expect(409)
  })

  it('never lets someone leave with money open, even when it is added at the same moment', async () => {
    for (let round = 0; round < 5; round++) {
      await resetDb()
      a = await signedIn(alice)
      b = await signedIn(bob)
      id = await createHousehold(a)
      await join(a, b, id)

      const [left, added] = await Promise.all([
        b.delete(`/api/households/${id}/members/${b.id}`),
        expense(a, 1000, a, [a, b]),
      ])
      // Either Bob left first (and the expense can't include him),
      // or the expense came first (and he can't leave owing €5).
      expect([left.status, added.status].sort()).toEqual(left.status === 204 ? [204, 400] : [201, 409])
      const balances = await db.expenseShare.count()
      expect(balances).toBe(left.status === 204 ? 0 : 2)
    }
  })
})
