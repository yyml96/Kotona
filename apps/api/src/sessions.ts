import type { NextFunction, Request, Response } from 'express'
import type { PublicUser } from '@kotona/shared'
import { db } from './db.ts'
import { HttpError } from './http-error.ts'
import { hashToken, newToken } from './tokens.ts'

export const SESSION_COOKIE = 'kotona_session'
const SESSION_DAYS = 30

/** Create a session for the user and set the cookie on the response. */
export async function startSession(res: Response, userId: string) {
  const token = newToken()
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000)
  await db.session.create({ data: { tokenHash: hashToken(token), userId, expiresAt } })

  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true, // JavaScript in the page can't read it, which limits XSS damage
    sameSite: 'lax', // not sent on cross-site form posts, which blocks CSRF
    secure: process.env.NODE_ENV === 'production', // HTTPS only in production
    expires: expiresAt,
    path: '/',
  })
}

/** Delete the current session (if any) and clear the cookie. Returns the session's token hash. */
export async function endSession(req: Request, res: Response): Promise<string | null> {
  const token: unknown = req.cookies?.[SESSION_COOKIE]
  res.clearCookie(SESSION_COOKIE, { path: '/' })
  if (typeof token !== 'string') return null
  const tokenHash = hashToken(token)
  await db.session.deleteMany({ where: { tokenHash } })
  return tokenHash
}

/** Look up the user a session token belongs to. Returns null for unknown or expired tokens. */
export async function userFromToken(token: string): Promise<PublicUser | null> {
  const session = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { select: { id: true, name: true, email: true } } },
  })
  if (!session) return null
  if (session.expiresAt < new Date()) {
    await db.session.delete({ where: { id: session.id } })
    return null
  }
  return session.user
}

/** Look up the signed-in user from the cookie. Returns null when not signed in. */
export async function currentUser(req: Request): Promise<PublicUser | null> {
  const token: unknown = req.cookies?.[SESSION_COOKIE]
  return typeof token === 'string' ? userFromToken(token) : null
}

declare global {
  namespace Express {
    interface Request {
      user?: PublicUser
    }
  }
}

/** Route guard: answers 401 unless someone is signed in, otherwise sets req.user. */
export async function requireUser(req: Request, _res: Response, next: NextFunction) {
  const user = await currentUser(req)
  if (!user) throw new HttpError(401, 'Please sign in')
  req.user = user
  next()
}
