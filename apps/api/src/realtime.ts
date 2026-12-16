// Live updates with Socket.IO. Changes still go through the REST routes, which
// validate and check permissions; afterwards they call broadcast() so everyone
// else in the household sees the change without reloading.
//
// Rooms: "household:<id>" for each household a socket has opened (members only),
// "user:<id>" for all of a user's tabs, "session:<hash>" for one login.
import type { Server as HttpServer } from 'node:http'
import type { Express, Request } from 'express'
import { Server } from 'socket.io'
import { z } from 'zod'
import type { ClientToServerEvents, PublicUser, ServerToClientEvents } from '@kotona/shared'
import { db } from './db.ts'
import { SESSION_COOKIE, userFromToken } from './sessions.ts'
import { hashToken } from './tokens.ts'

type SocketData = { user: PublicUser; sessionHash: string }
export type Io = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>

export const householdRoom = (id: string) => `household:${id}`
export const userRoom = (id: string) => `user:${id}`
export const sessionRoom = (hash: string) => `session:${hash}`

/** Read one cookie from a raw Cookie header. */
function readCookie(header: string | undefined, name: string) {
  for (const part of header?.split(';') ?? []) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return decodeURIComponent(rest.join('='))
  }
  return undefined
}

export function attachRealtime(server: HttpServer, app: Express): Io {
  const io: Io = new Server(server, { serveClient: false })

  // The handshake is an ordinary HTTP request from the same origin, so the
  // browser sends the session cookie with it: no separate token needed.
  io.use(async (socket, next) => {
    try {
      const token = readCookie(socket.request.headers.cookie, SESSION_COOKIE)
      const user = token ? await userFromToken(token) : null
      if (!user || !token) return next(new Error('Please sign in'))
      socket.data = { user, sessionHash: hashToken(token) }
      next()
    } catch (err) {
      console.error(err)
      next(new Error('Something went wrong'))
    }
  })

  io.on('connection', (socket) => {
    const { user, sessionHash } = socket.data
    socket.join([userRoom(user.id), sessionRoom(sessionHash)])

    socket.on('household:join', async (householdId, done) => {
      if (typeof done !== 'function') return
      try {
        // Same rule as the REST routes: only members, and an outsider can't
        // tell "not a member" apart from "doesn't exist".
        const id = z.uuid().safeParse(householdId)
        const membership = id.success
          ? await db.membership.findUnique({
              where: { householdId_userId: { householdId: id.data, userId: user.id } },
            })
          : null
        if (!membership) return done({ ok: false, error: 'Household not found' })
        await socket.join(householdRoom(membership.householdId))
        done({ ok: true })
      } catch (err) {
        console.error(err)
        done({ ok: false, error: 'Something went wrong' })
      }
    })

    socket.on('household:leave', (householdId) => {
      if (typeof householdId === 'string') socket.leave(householdRoom(householdId))
    })
  })

  app.locals.io = io
  return io
}

/** The Socket.IO server, if one is attached (API tests without sockets have none). */
export const realtime = (req: Request): Io | undefined => req.app.locals.io

/** Take a user out of a household's room, on every tab, and tell them. */
export function revokeAccess(req: Request, householdId: string, userId: string) {
  const io = realtime(req)
  if (!io) return
  io.in(userRoom(userId)).socketsLeave(householdRoom(householdId))
  io.to(userRoom(userId)).emit('household:gone', householdId)
}

/** The household was deleted: empty its room and tell everyone who had it open. */
export function closeHousehold(req: Request, householdId: string) {
  const io = realtime(req)
  if (!io) return
  io.to(householdRoom(householdId)).emit('household:gone', householdId)
  io.in(householdRoom(householdId)).socketsLeave(householdRoom(householdId))
}
