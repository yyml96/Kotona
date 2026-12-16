// Chore rotation rules and helpers shared by the chores routes and the
// member routes (someone leaving hands their turns on).
import type { Request } from 'express'
import type { Chore } from '@kotona/shared'
import type { Tx } from './access.ts'
import { db } from './db.ts'
import { householdRoom, realtime } from './realtime.ts'

// ---- Calendar days ----
// Due dates are stored as Postgres DATE and handled as UTC midnight in JS,
// so adding days never trips over daylight-saving changes.

export const parseDay = (day: string) => new Date(`${day}T00:00:00.000Z`)
export const formatDay = (date: Date) => date.toISOString().slice(0, 10)
export const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000)

/**
 * Is `day` someone's "today" somewhere on Earth? Time zones run from UTC-12
 * to UTC+14, so a person's local date is at most one day off the UTC date.
 */
export function isPlausibleToday(day: string, now = new Date()) {
  const utcToday = parseDay(formatDay(now))
  const diff = Math.abs(parseDay(day).getTime() - utcToday.getTime())
  return diff <= 86_400_000
}

// ---- Rotation ----

/** The person after `current` in the rotation, wrapping round. Null if nobody is in it. */
export function nextInRotation(rotation: string[], current: string | null): string | null {
  if (rotation.length === 0) return null
  const i = current === null ? -1 : rotation.indexOf(current)
  return rotation[(i + 1) % rotation.length]!
}

/**
 * Whose turn it is after the rotation changes from `before` to `after`.
 * If the current person is still in, nothing changes; otherwise the turn goes
 * to the next person after them (in the old order) who is still in.
 */
export function turnAfterChange(before: string[], after: string[], current: string | null) {
  if (current !== null && after.includes(current)) return current
  const kept = new Set(after)
  const start = current === null ? -1 : before.indexOf(current)
  for (let step = 1; step <= before.length; step++) {
    const id = before[(start + step) % before.length]!
    if (kept.has(id)) return id
  }
  return after[0] ?? null
}

// ---- Loading and sending ----

export const choreInclude = {
  assignee: { select: { id: true, name: true } },
  participants: {
    orderBy: { position: 'asc' },
    include: { membership: { include: { user: { select: { id: true, name: true } } } } },
  },
  completions: { orderBy: { createdAt: 'desc' }, take: 1, include: { user: { select: { name: true } } } },
} as const

type Row = Awaited<ReturnType<typeof db.chore.findFirstOrThrow<{ include: typeof choreInclude }>>>

export const toChore = (row: Row): Chore => ({
  id: row.id,
  title: row.title,
  intervalDays: row.intervalDays,
  dueOn: formatDay(row.dueOn),
  turn: row.turn,
  assignee: row.assignee,
  rotation: row.participants.map((p) => p.membership.user),
  lastDone: row.completions[0]
    ? { by: row.completions[0].user?.name ?? null, on: formatDay(row.completions[0].completedOn) }
    : null,
  updatedAt: row.updatedAt.toISOString(),
})

/** Lock one chore of this household for the rest of the transaction. False if there is none. */
export async function lockChore(tx: Tx, householdId: string, choreId: string) {
  const rows = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM "Chore" WHERE id = ${choreId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`
  return rows.length > 0
}

/** Replace a chore's rotation with `userIds`, in that order. */
export async function setRotation(tx: Tx, householdId: string, choreId: string, userIds: string[]) {
  await tx.choreParticipant.deleteMany({ where: { choreId } })
  await tx.choreParticipant.createMany({
    data: userIds.map((userId, position) => ({ choreId, householdId, userId, position })),
  })
}

/**
 * Before a member leaves: pass on every turn that is theirs, and return the
 * chores whose rotation they were in. Their participant rows then go with the
 * membership (onDelete: Cascade). Runs inside the household lock.
 */
export async function handOverChores(tx: Tx, householdId: string, userId: string) {
  const chores = await tx.chore.findMany({
    where: { householdId, OR: [{ assigneeId: userId }, { participants: { some: { userId } } }] },
    include: { participants: { orderBy: { position: 'asc' } } },
  })
  for (const chore of chores) {
    const before = chore.participants.map((p) => p.userId)
    const after = before.filter((id) => id !== userId)
    await tx.chore.update({
      where: { id: chore.id },
      // Always bump updatedAt: the rotation shown on screen changes either way.
      data: { assigneeId: turnAfterChange(before, after, chore.assigneeId), updatedAt: new Date() },
    })
  }
  return chores.map((c) => c.id)
}

/** Send the latest copy of some chores to everyone with the household open. */
export async function broadcastChores(req: Request, householdId: string, choreIds: string[]) {
  const io = realtime(req)
  if (!io || choreIds.length === 0) return
  const rows = await db.chore.findMany({ where: { id: { in: choreIds } }, include: choreInclude })
  for (const row of rows) io.to(householdRoom(householdId)).emit('chore:saved', householdId, toChore(row))
}
