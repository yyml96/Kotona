import { useEffect, useRef, useState } from 'react'
import { errorMessage } from './api.ts'
import { getSocket } from './socket.ts'

/**
 * Keep a household tab in sync: join the household's room, then call `load`.
 * Joining first means a change made while loading arrives as an event instead
 * of being lost. Rooms don't survive a reconnect, so this runs again every time
 * the socket (re)connects. Each page listens for its own events.
 */
export function useLiveHousehold(householdId: string, load: () => Promise<void>) {
  const [online, setOnline] = useState(true)
  const [error, setError] = useState('')
  // The latest load function, without re-joining the room when it changes.
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })

  useEffect(() => {
    const socket = getSocket()

    async function sync() {
      let joined
      try {
        joined = await socket.emitWithAck('household:join', householdId)
      } catch {
        return // disconnected before the answer came; the next connect syncs again
      }
      if (!joined.ok) return setError(joined.error)
      try {
        await loadRef.current()
        setError('')
      } catch (err) {
        setError(errorMessage(err))
      }
    }

    const onConnect = () => {
      setOnline(true)
      sync()
    }
    const onDisconnect = () => setOnline(false)

    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    if (socket.connected) onConnect()
    // Only start connecting if it isn't already: calling connect() while the
    // first attempt is half done sends a second handshake, and the server
    // drops the connection (seen as a one-second "Reconnecting…" on load).
    else if (!socket.active) socket.connect()

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.emit('household:leave', householdId)
    }
  }, [householdId])

  return { online, error, setError }
}

/** The user's own calendar day as "YYYY-MM-DD" (not UTC's). */
export function localDay(date = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
