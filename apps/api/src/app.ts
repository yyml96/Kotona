import cookieParser from 'cookie-parser'
import express, { type ErrorRequestHandler } from 'express'
import { ZodError } from 'zod'
import type { ApiError } from '@kotona/shared'
import { HttpError } from './http-error.ts'
import { defaultLoginLimits, loginRateLimit, type LoginLimits } from './rate-limit.ts'
import { authRouter } from './routes/auth.ts'
import { householdsRouter } from './routes/households.ts'
import { invitesRouter } from './routes/invites.ts'

type AppOptions = {
  loginLimits?: LoginLimits
}

export function createApp({ loginLimits = defaultLoginLimits }: AppOptions = {}) {
  const app = express()
  app.disable('x-powered-by')
  // Behind a hosting proxy (Render), trust its X-Forwarded-For so req.ip is the
  // visitor's address and not the proxy's. Set TRUST_PROXY=1 there.
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY))
  app.use(express.json({ limit: '100kb' }))
  app.use(cookieParser())

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true })
  })
  app.post('/api/auth/login', ...loginRateLimit(loginLimits))
  app.use('/api/auth', authRouter)
  app.use('/api/households', householdsRouter)
  app.use('/api/invites', invitesRouter)

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' } satisfies ApiError)
  })

  // Express 5 passes errors from async routes here automatically.
  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ZodError) {
      const fields: Record<string, string> = {}
      for (const issue of err.issues) {
        const key = issue.path.join('.') || 'form'
        fields[key] ??= issue.message
      }
      res.status(400).json({ error: 'Please check the form', fields } satisfies ApiError)
      return
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, fields: err.fields } satisfies ApiError)
      return
    }
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON' } satisfies ApiError)
      return
    }
    console.error(err)
    res.status(500).json({ error: 'Something went wrong' } satisfies ApiError)
  }
  app.use(onError)

  return app
}
