// Slows down password guessing on the login route.
import type { Request } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import type { ApiError } from '@kotona/shared'

export type LoginLimits = {
  /** Failed attempts allowed per IP address and email in the window. */
  perAccount: number
  /** Failed attempts allowed per IP address across all emails (stops trying one password on many accounts). */
  perIp: number
}

export const defaultLoginLimits: LoginLimits = { perAccount: 10, perIp: 100 }

const WINDOW_MINUTES = 15

// ipKeyGenerator groups IPv6 addresses by /56 network, since one person
// usually controls a whole IPv6 block and could otherwise rotate addresses.
const ipKey = (req: Request) => ipKeyGenerator(req.ip ?? 'unknown')
const emailKey = (req: Request) => String(req.body?.email ?? '').trim().toLowerCase()

function limiter(limit: number, keyGenerator: (req: Request) => string) {
  return rateLimit({
    windowMs: WINDOW_MINUTES * 60 * 1000,
    limit,
    // Only failed logins count, so someone who types their password right isn't slowed down.
    skipSuccessfulRequests: true,
    keyGenerator,
    standardHeaders: 'draft-8', // RateLimit and RateLimit-Policy headers
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: `Too many failed attempts. Try again in ${WINDOW_MINUTES} minutes.`,
      } satisfies ApiError)
    },
  })
}

/**
 * Two counters: one per IP and email, one per IP. Counts live in memory, which is
 * fine for one server; with several servers they'd move to a shared store such as Redis.
 */
export function loginRateLimit(limits: LoginLimits) {
  return [
    limiter(limits.perAccount, (req) => `${ipKey(req)}|${emailKey(req)}`),
    limiter(limits.perIp, ipKey),
  ]
}
