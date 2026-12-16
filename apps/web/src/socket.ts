// One Socket.IO connection for the whole app, opened on first use.
// It rides on the session cookie, so there's nothing to log in to.
import { io, type Socket } from 'socket.io-client'
import type { ClientToServerEvents, ServerToClientEvents } from '@kotona/shared'

// Socket<events we listen to, events we send>
export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>

let socket: AppSocket | undefined

export function getSocket(): AppSocket {
  socket ??= io({ withCredentials: true })
  return socket
}
