import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db.ts'
import {
  alice,
  bob,
  carol,
  connected,
  createHousehold,
  join,
  joinHousehold,
  record,
  resetDb,
  settle,
  signedIn,
  startRealtime,
  type SignedIn,
} from './helpers.ts'

let live: Awaited<ReturnType<typeof startRealtime>>
let a: SignedIn
let b: SignedIn
let id: string
const items = () => `/api/households/${id}/items`

beforeEach(async () => {
  await resetDb()
  live = await startRealtime()
  a = await signedIn(alice)
  b = await signedIn(bob)
  id = await createHousehold(a)
  await join(a, b, id)
})
afterEach(() => live.stop())
afterAll(() => db.$disconnect())

/** A connected socket for `user` that has opened the household. */
async function openList(user: SignedIn) {
  const socket = live.connect(user.cookie)
  await connected(socket)
  expect(await joinHousehold(socket, id)).toEqual({ ok: true })
  return socket
}

describe('connecting', () => {
  it('refuses a socket without a session', async () => {
    await expect(connected(live.connect())).rejects.toThrow('Please sign in')
  })

  it('refuses a made-up session cookie', async () => {
    await expect(connected(live.connect('kotona_session=forged'))).rejects.toThrow('Please sign in')
  })

  it("won't let an outsider open a household", async () => {
    const c = await signedIn(carol)
    const socket = live.connect(c.cookie)
    await connected(socket)
    expect(await joinHousehold(socket, id)).toEqual({ ok: false, error: 'Household not found' })
    expect(await joinHousehold(socket, 'not-a-uuid')).toEqual({
      ok: false,
      error: 'Household not found',
    })

    const seen = record(socket, 'item:saved')
    await a.post(items()).send({ name: 'Milk' }).expect(201)
    await settle()
    expect(seen).toEqual([])
  })
})

describe('live shopping list', () => {
  it('sends every change to everyone who has the list open', async () => {
    const bobSocket = await openList(b)
    const saved = record(bobSocket, 'item:saved')
    const removed = record(bobSocket, 'item:removed')
    const cleared = record(bobSocket, 'items:cleared')

    const milk = await a.post(items()).send({ name: 'Milk' }).expect(201)
    const bread = await a.post(items()).send({ name: 'Bread' }).expect(201)
    await a.patch(`${items()}/${milk.body.item.id}`).send({ checked: true }).expect(200)
    await a.delete(`${items()}/${bread.body.item.id}`).expect(204)
    await a.delete(`${items()}/checked`).expect(200)
    await settle()

    expect(saved.map(([hid, item]) => [hid, item.name, item.checked])).toEqual([
      [id, 'Milk', false],
      [id, 'Bread', false],
      [id, 'Milk', true],
    ])
    expect(removed).toEqual([[id, bread.body.item.id]])
    expect(cleared).toEqual([[id, [milk.body.item.id]]])
  })

  it("doesn't send one household's changes to another", async () => {
    const otherHousehold = await createHousehold(b, "Bob's cottage")
    const aliceSocket = await openList(a)
    const seen = record(aliceSocket, 'item:saved')

    await b.post(`/api/households/${otherHousehold}/items`).send({ name: 'Firewood' }).expect(201)
    await settle()
    expect(seen).toEqual([])
  })

  it('stops updates at once for a removed member', async () => {
    const bobSocket = await openList(b)
    const saved = record(bobSocket, 'item:saved')
    const gone = record(bobSocket, 'household:gone')

    await a.delete(`/api/households/${id}/members/${b.id}`).expect(204)
    await a.post(items()).send({ name: 'Milk' }).expect(201)
    await settle()

    expect(gone).toEqual([[id]])
    expect(saved).toEqual([])
    // And he can't just join again.
    expect((await joinHousehold(bobSocket, id)).ok).toBe(false)
  })

  it('tells everyone when the household is deleted', async () => {
    const bobSocket = await openList(b)
    const gone = record(bobSocket, 'household:gone')
    await a.delete(`/api/households/${id}`).expect(204)
    await settle()
    expect(gone).toEqual([[id]])
  })

  it('disconnects the sockets of a session on logout', async () => {
    const bobSocket = await openList(b)
    const disconnected = new Promise((resolve) => bobSocket.once('disconnect', resolve))
    await b.post('/api/auth/logout').expect(204)
    await expect(disconnected).resolves.toBe('io server disconnect')
  })
})
