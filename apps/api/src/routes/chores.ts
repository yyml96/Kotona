// The household's chores. Any member can add, change, remove and complete them.
import { Router } from 'express'
import { completeChoreSchema, createChoreSchema, updateChoreSchema } from '@kotona/shared'
import { requireMember } from '../access.ts'
import {
  addDays,
  choreInclude,
  isPlausibleToday,
  lockChore,
  nextInRotation,
  parseDay,
  setRotation,
  toChore,
  turnAfterChange,
} from '../chores.ts'
import { db } from '../db.ts'
import { HttpError } from '../http-error.ts'
import { householdRoom, realtime } from '../realtime.ts'

export const choresRouter = Router({ mergeParams: true })
choresRouter.use(requireMember)

const notFound = () => new HttpError(404, 'Chore not found')

/** 400 unless every id belongs to a member of this household. */
async function assertMembers(householdId: string, userIds: string[]) {
  const count = await db.membership.count({ where: { householdId, userId: { in: userIds } } })
  if (count !== userIds.length) {
    throw new HttpError(400, 'Check the rotation', {
      participantIds: 'Everyone in the rotation must be a member of this household',
    })
  }
}

const load = async (choreId: string) =>
  toChore(await db.chore.findUniqueOrThrow({ where: { id: choreId }, include: choreInclude }))

choresRouter.get('/', async (req, res) => {
  const rows = await db.chore.findMany({
    where: { householdId: req.membership!.householdId },
    include: choreInclude,
    orderBy: [{ dueOn: 'asc' }, { title: 'asc' }],
  })
  res.json({ chores: rows.map(toChore) })
})

choresRouter.post('/', async (req, res) => {
  const input = createChoreSchema.parse(req.body)
  const { householdId } = req.membership!
  await assertMembers(householdId, input.participantIds)

  const created = await db.$transaction(async (tx) => {
    const chore = await tx.chore.create({
      data: {
        householdId,
        title: input.title,
        intervalDays: input.intervalDays,
        dueOn: parseDay(input.dueOn),
        assigneeId: input.participantIds[0]!, // the first person in the list starts
      },
    })
    await setRotation(tx, householdId, chore.id, input.participantIds)
    return chore
  })
  const chore = await load(created.id)
  realtime(req)?.to(householdRoom(householdId)).emit('chore:saved', householdId, chore)
  res.status(201).json({ chore })
})

choresRouter.patch('/:choreId', async (req, res) => {
  const input = updateChoreSchema.parse(req.body)
  const { householdId } = req.membership!
  const choreId = String(req.params.choreId)
  if (input.participantIds) await assertMembers(householdId, input.participantIds)

  await db.$transaction(async (tx) => {
    if (!(await lockChore(tx, householdId, choreId))) throw notFound()
    const existing = await tx.chore.findUniqueOrThrow({
      where: { id: choreId },
      include: { participants: { orderBy: { position: 'asc' } } },
    })

    let assigneeId = existing.assigneeId
    if (input.participantIds) {
      const before = existing.participants.map((p) => p.userId)
      assigneeId = turnAfterChange(before, input.participantIds, existing.assigneeId)
      await setRotation(tx, householdId, choreId, input.participantIds)
    }
    await tx.chore.update({
      where: { id: choreId },
      data: {
        title: input.title,
        intervalDays: input.intervalDays,
        dueOn: input.dueOn && parseDay(input.dueOn),
        assigneeId,
        updatedAt: new Date(), // also when only the rotation changed
      },
    })
  })
  const chore = await load(choreId)
  realtime(req)?.to(householdRoom(householdId)).emit('chore:saved', householdId, chore)
  res.json({ chore })
})

/** Mark the current turn done: log it, pass the turn on, set the next due date. */
choresRouter.post('/:choreId/complete', async (req, res) => {
  const input = completeChoreSchema.parse(req.body)
  if (!isPlausibleToday(input.completedOn)) {
    throw new HttpError(400, 'Check the date', { completedOn: "That isn't today's date" })
  }
  const { householdId } = req.membership!
  const choreId = String(req.params.choreId)

  await db.$transaction(async (tx) => {
    if (!(await lockChore(tx, householdId, choreId))) throw notFound()
    const existing = await tx.chore.findUniqueOrThrow({
      where: { id: choreId },
      include: { participants: { orderBy: { position: 'asc' } } },
    })
    // The screen was out of date: someone else already completed this turn.
    if (existing.turn !== input.turn) {
      throw new HttpError(409, 'Someone has already marked this done')
    }

    const completedOn = parseDay(input.completedOn)
    const rotation = existing.participants.map((p) => p.userId)
    await tx.choreCompletion.create({ data: { choreId, userId: req.user!.id, completedOn } })
    await tx.chore.update({
      where: { id: choreId },
      data: {
        turn: existing.turn + 1,
        // The turn passes on from whoever's turn it was, even if someone else
        // did it for them: covering for a flatmate doesn't skip your own turn.
        assigneeId: nextInRotation(rotation, existing.assigneeId),
        // Counted from the day it was done, so a late chore isn't due again at once.
        dueOn: addDays(completedOn, existing.intervalDays),
      },
    })
  })
  const chore = await load(choreId)
  realtime(req)?.to(householdRoom(householdId)).emit('chore:saved', householdId, chore)
  res.json({ chore })
})

choresRouter.delete('/:choreId', async (req, res) => {
  const { householdId } = req.membership!
  const choreId = String(req.params.choreId)
  const { count } = await db.chore.deleteMany({ where: { id: choreId, householdId } })
  if (count === 0) throw notFound()
  realtime(req)?.to(householdRoom(householdId)).emit('chore:removed', householdId, choreId)
  res.status(204).end()
})

