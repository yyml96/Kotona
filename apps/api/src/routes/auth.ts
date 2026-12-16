import { hash, verify } from '@node-rs/argon2'
import { Router } from 'express'
import { loginSchema, signupSchema, type PublicUser } from '@kotona/shared'
import { db } from '../db.ts'
import { HttpError } from '../http-error.ts'
import { realtime, sessionRoom } from '../realtime.ts'
import { endSession, requireUser, startSession } from '../sessions.ts'

export const authRouter = Router()

const toPublic = (u: PublicUser): PublicUser => ({ id: u.id, name: u.name, email: u.email })

// Used when the email isn't found, so a failed login takes the same time
// whether or not the account exists (stops attackers listing accounts by timing).
const dummyHash = hash('not-a-real-password-just-for-timing')

authRouter.post('/signup', async (req, res) => {
  const input = signupSchema.parse(req.body)

  const existing = await db.user.findUnique({ where: { email: input.email } })
  if (existing) {
    throw new HttpError(409, 'An account with this email already exists', {
      email: 'This email is already registered',
    })
  }

  const user = await db.user.create({
    data: { name: input.name, email: input.email, passwordHash: await hash(input.password) },
  })
  await startSession(res, user.id)
  res.status(201).json({ user: toPublic(user) })
})

authRouter.post('/login', async (req, res) => {
  const input = loginSchema.parse(req.body)

  const user = await db.user.findUnique({ where: { email: input.email } })
  const ok = await verify(user?.passwordHash ?? (await dummyHash), input.password)
  if (!user || !ok) throw new HttpError(401, 'Wrong email or password')

  await startSession(res, user.id)
  res.json({ user: toPublic(user) })
})

authRouter.post('/logout', async (req, res) => {
  const sessionHash = await endSession(req, res)
  // Close this login's live connections too, so a logged-out tab stops receiving updates.
  if (sessionHash) realtime(req)?.in(sessionRoom(sessionHash)).disconnectSockets(true)
  res.status(204).end()
})

authRouter.get('/me', requireUser, (req, res) => {
  res.json({ user: req.user })
})
