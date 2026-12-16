import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import request from 'supertest'
import { io as connect, type Socket } from 'socket.io-client'
import type { ClientToServerEvents, ServerToClientEvents } from '@kotona/shared'
import { attachRealtime } from '../src/realtime.ts'
import { createApp } from '../src/app.ts'
import { db } from '../src/db.ts'

export const app = createApp()

/** Empty every table, so each test starts from a clean database. */
export async function resetDb() {
  await db.$executeRawUnsafe('TRUNCATE "ExpenseShare", "Expense", "Payment", "ChoreCompletion", "ChoreParticipant", "Chore", "ShoppingItem", "Invite", "Membership", "Household", "Session", "User" CASCADE')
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
  const cookie = res.headers['set-cookie']![0]!.split(';')[0]!
  return Object.assign(b, { id: res.body.user.id as string, cookie })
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

export type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>

/**
 * Attach Socket.IO to the shared test app and listen on a random port.
 * REST calls through browser() then broadcast through the same Socket.IO server.
 */
export async function startRealtime() {
  const server = createServer(app)
  const io = attachRealtime(server, app)
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const url = `http://localhost:${(server.address() as AddressInfo).port}`
  const sockets: ClientSocket[] = []

  return {
    /** Open a socket, signed in with the given cookie (or none). */
    connect(cookie?: string): ClientSocket {
      const socket: ClientSocket = connect(url, {
        transports: ['websocket'],
        extraHeaders: cookie ? { cookie } : {},
        reconnection: false,
        forceNew: true,
      })
      sockets.push(socket)
      return socket
    },
    async stop() {
      for (const s of sockets) s.disconnect()
      await io.close() // also closes the HTTP server
      delete app.locals.io
    },
  }
}

/** Resolve when the socket connects; reject with the server's reason if refused. */
export const connected = (socket: ClientSocket) =>
  new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve())
    socket.once('connect_error', reject)
  })

export const joinHousehold = (socket: ClientSocket, householdId: string) =>
  socket.emitWithAck('household:join', householdId)

/** Collect every event of one type that a socket receives. */
export function record<E extends keyof ServerToClientEvents>(socket: ClientSocket, event: E) {
  const seen: Parameters<ServerToClientEvents[E]>[] = []
  socket.on(event, ((...args: Parameters<ServerToClientEvents[E]>) => seen.push(args)) as never)
  return seen
}

/** Give in-flight socket messages time to arrive (used to check something did NOT arrive). */
export const settle = () => new Promise((r) => setTimeout(r, 100))
