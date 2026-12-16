// Who may do what inside a household. Every household route goes through
// requireMember, so a user can never read or change another household's data.
import type { NextFunction, Request, Response } from 'express'
import { z } from 'zod'
import { db } from './db.ts'
import type { Membership } from './generated/prisma/client.ts'
import { HttpError } from './http-error.ts'

declare global {
  namespace Express {
    interface Request {
      membership?: Membership
    }
  }
}

// Same answer for "doesn't exist" and "not yours": a 403 would tell an
// outsider that the household exists.
const notFound = () => new HttpError(404, 'Household not found')

/** Route guard for /:householdId routes. Runs after requireUser; sets req.membership. */
export async function requireMember(req: Request, _res: Response, next: NextFunction) {
  const householdId = z.uuid().safeParse(req.params.householdId)
  if (!householdId.success) throw notFound()

  const membership = await db.membership.findUnique({
    where: { householdId_userId: { householdId: householdId.data, userId: req.user!.id } },
  })
  if (!membership) throw notFound()
  req.membership = membership
  next()
}

/** Route guard: the signed-in user must be an admin of this household. Runs after requireMember. */
export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.membership?.role !== 'ADMIN') {
    throw new HttpError(403, 'Only admins of this household can do that')
  }
  next()
}

export type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0]

/**
 * Run a change to a household's members while holding a lock on the household row.
 * Two admins demoting each other at the same moment would otherwise both see
 * "there's another admin" and leave the household with none.
 */
export function withHouseholdLock<T>(householdId: string, fn: (tx: Tx) => Promise<T>) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Household" WHERE id = ${householdId}::uuid FOR UPDATE`
    return fn(tx)
  })
}

/** Throws 409 unless the household has an admin other than `userId`. */
export async function assertAnotherAdmin(tx: Tx, householdId: string, userId: string) {
  const others = await tx.membership.count({
    where: { householdId, role: 'ADMIN', userId: { not: userId } },
  })
  if (others === 0) {
    throw new HttpError(409, 'A household needs at least one admin. Make someone else an admin first.')
  }
}
