import cookieParser from 'cookie-parser'
import express, { type ErrorRequestHandler } from 'express'
import { ZodError } from 'zod'
import type { ApiError } from '@kotona/shared'
import { HttpError } from './http-error.ts'
import { authRouter } from './routes/auth.ts'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '100kb' }))
  app.use(cookieParser())

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true })
  })
  app.use('/api/auth', authRouter)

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
