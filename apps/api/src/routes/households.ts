import { Router } from 'express'
import {
  householdNameSchema,
  updateMemberSchema,
  type HouseholdDetail,
  type HouseholdSummary,
  type Invite,
} from '@kotona/shared'
import { assertAnotherAdmin, requireAdmin, requireMember, withHouseholdLock } from '../access.ts'
import { db } from '../db.ts'
import { HttpError } from '../http-error.ts'
import { closeHousehold, revokeAccess } from '../realtime.ts'
import { requireUser } from '../sessions.ts'
import { broadcastChores, handOverChores } from '../chores.ts'
import { choresRouter } from './chores.ts'
import { costsRouter } from './costs.ts'
import { assertSettled } from '../costs.ts'
import { itemsRouter } from './items.ts'
import { hashToken, newToken } from '../tokens.ts'

export const householdsRouter = Router()
householdsRouter.use(requireUser)
householdsRouter.use('/:householdId/items', itemsRouter)
householdsRouter.use('/:householdId/chores', choresRouter)
householdsRouter.use('/:householdId/costs', costsRouter)

const INVITE_DAYS = 7

/** My households. */
householdsRouter.get('/', async (req, res) => {
  const memberships = await db.membership.findMany({
    where: { userId: req.user!.id },
    include: { household: { include: { _count: { select: { members: true } } } } },
    orderBy: { household: { name: 'asc' } },
  })
  const households: HouseholdSummary[] = memberships.map((m) => ({
    id: m.household.id,
    name: m.household.name,
    myRole: m.role,
    memberCount: m.household._count.members,
  }))
  res.json({ households })
})

/** Create a household; the creator becomes its first admin. */
householdsRouter.post('/', async (req, res) => {
  const { name } = householdNameSchema.parse(req.body)
  const household = await db.household.create({
    data: { name, members: { create: { userId: req.user!.id, role: 'ADMIN' } } },
  })
  res.status(201).json({ household: { id: household.id, name: household.name } })
})

householdsRouter.get('/:householdId', requireMember, async (req, res) => {
  const { householdId, role } = req.membership!
  const household = await db.household.findUniqueOrThrow({
    where: { id: householdId },
    include: {
      members: {
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { joinedAt: 'asc' },
      },
    },
  })
  const detail: HouseholdDetail = {
    id: household.id,
    name: household.name,
    myRole: role,
    members: household.members.map((m) => ({
      ...m.user,
      role: m.role,
      joinedAt: m.joinedAt.toISOString(),
    })),
  }
  res.json({ household: detail })
})

householdsRouter.patch('/:householdId', requireMember, requireAdmin, async (req, res) => {
  const { name } = householdNameSchema.parse(req.body)
  const household = await db.household.update({
    where: { id: req.membership!.householdId },
    data: { name },
  })
  res.json({ household: { id: household.id, name: household.name } })
})

householdsRouter.delete('/:householdId', requireMember, requireAdmin, async (req, res) => {
  // Memberships and invites go with it (onDelete: Cascade in the schema).
  await db.household.delete({ where: { id: req.membership!.householdId } })
  closeHousehold(req, req.membership!.householdId)
  res.status(204).end()
})

// ---- Members ----

householdsRouter.patch(
  '/:householdId/members/:userId',
  requireMember,
  requireAdmin,
  async (req, res) => {
    const { role } = updateMemberSchema.parse(req.body)
    const { householdId } = req.membership!
    const userId = String(req.params.userId)

    await withHouseholdLock(householdId, async (tx) => {
      const target = await tx.membership.findFirst({ where: { householdId, userId } })
      if (!target) throw new HttpError(404, 'Member not found')
      if (target.role === 'ADMIN' && role !== 'ADMIN') {
        await assertAnotherAdmin(tx, householdId, userId)
      }
      await tx.membership.update({
        where: { householdId_userId: { householdId, userId } },
        data: { role },
      })
    })
    res.status(204).end()
  },
)

/** Remove a member (admins), or leave the household (anyone, with their own id). */
householdsRouter.delete('/:householdId/members/:userId', requireMember, async (req, res) => {
  const { householdId, userId: myId, role: myRole } = req.membership!
  const userId = String(req.params.userId)
  const leaving = userId === myId
  if (!leaving && myRole !== 'ADMIN') {
    throw new HttpError(403, 'Only admins of this household can do that')
  }

  const result = await withHouseholdLock(householdId, async (tx) => {
    const target = await tx.membership.findFirst({
      where: { householdId, userId },
      include: { user: { select: { name: true } } },
    })
    if (!target) throw new HttpError(404, 'Member not found')

    const memberCount = await tx.membership.count({ where: { householdId } })
    if (memberCount === 1) {
      // The last person out: nothing would be left to manage it, so delete it.
      await tx.household.delete({ where: { id: householdId } })
      return { deleted: true, chores: [] }
    }
    if (target.role === 'ADMIN') await assertAnotherAdmin(tx, householdId, userId)
    // Money owed to or by someone can't just disappear with them.
    await assertSettled(tx, householdId, userId, target.user.name, leaving)
    // Their turns pass to the next person before they leave the rotations.
    const chores = await handOverChores(tx, householdId, userId)
    await tx.membership.delete({ where: { householdId_userId: { householdId, userId } } })
    return { deleted: false, chores }
  })
  // Live updates stop at once for whoever is no longer a member.
  if (result.deleted) closeHousehold(req, householdId)
  else {
    revokeAccess(req, householdId, userId)
    await broadcastChores(req, householdId, result.chores)
  }
  res.status(204).end()
})

// ---- Invite links (admins only) ----

householdsRouter.get('/:householdId/invites', requireMember, requireAdmin, async (req, res) => {
  const invites = await db.invite.findMany({
    where: { householdId: req.membership!.householdId, expiresAt: { gt: new Date() } },
    include: { createdBy: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
  })
  res.json({
    invites: invites.map(
      (i): Invite => ({
        id: i.id,
        createdBy: i.createdBy.name,
        expiresAt: i.expiresAt.toISOString(),
      }),
    ),
  })
})

householdsRouter.post('/:householdId/invites', requireMember, requireAdmin, async (req, res) => {
  const token = newToken()
  const invite = await db.invite.create({
    data: {
      tokenHash: hashToken(token),
      householdId: req.membership!.householdId,
      createdById: req.user!.id,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
    },
  })
  // The token is only ever returned here: the database keeps just its hash.
  res.status(201).json({
    invite: { id: invite.id, createdBy: req.user!.name, expiresAt: invite.expiresAt.toISOString() },
    token,
  })
})

householdsRouter.delete(
  '/:householdId/invites/:inviteId',
  requireMember,
  requireAdmin,
  async (req, res) => {
    // Scoped by household too, so an admin can't revoke another household's invite by id.
    const { count } = await db.invite.deleteMany({
      where: { id: String(req.params.inviteId), householdId: req.membership!.householdId },
    })
    if (count === 0) throw new HttpError(404, 'Invite not found')
    res.status(204).end()
  },
)
