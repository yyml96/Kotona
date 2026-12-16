// Opening and accepting an invite link: /invite/<token> in the web app.
import { Router } from 'express'
import type { InvitePreview } from '@kotona/shared'
import { db } from '../db.ts'
import { HttpError } from '../http-error.ts'
import { currentUser, requireUser } from '../sessions.ts'
import { hashToken } from '../tokens.ts'

export const invitesRouter = Router()

async function findInvite(token: string) {
  const invite = await db.invite.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      household: { include: { _count: { select: { members: true } } } },
      createdBy: { select: { name: true } },
    },
  })
  if (!invite || invite.expiresAt < new Date()) {
    throw new HttpError(404, 'This invite link is not valid. It may have expired or been cancelled.')
  }
  return invite
}

/** Anyone holding the link may see which household it's for, signed in or not. */
invitesRouter.get('/:token', async (req, res) => {
  const invite = await findInvite(req.params.token)
  const user = await currentUser(req)
  const preview: InvitePreview = {
    householdId: invite.householdId,
    householdName: invite.household.name,
    invitedBy: invite.createdBy.name,
    memberCount: invite.household._count.members,
  }
  if (user) {
    const membership = await db.membership.findUnique({
      where: { householdId_userId: { householdId: invite.householdId, userId: user.id } },
    })
    preview.alreadyMember = Boolean(membership)
  }
  res.json({ invite: preview })
})

invitesRouter.post('/:token/accept', requireUser, async (req, res) => {
  const invite = await findInvite(req.params.token)
  // skipDuplicates: joining twice (a double click, two tabs) is harmless, not an error.
  const { count } = await db.membership.createMany({
    data: [{ householdId: invite.householdId, userId: req.user!.id, role: 'MEMBER' }],
    skipDuplicates: true,
  })
  res.status(count ? 201 : 200).json({ householdId: invite.householdId })
})
