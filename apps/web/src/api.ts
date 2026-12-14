import type { ApiError, LoginInput, PublicUser, SignupInput } from '@kotona/shared'

/** Thrown for any non-2xx answer; carries the API's message and per-field errors. */
export class ApiRequestError extends Error {
  status: number
  fields: Record<string, string>

  constructor(status: number, body: ApiError) {
    super(body.error)
    this.status = status
    this.fields = body.fields ?? {}
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  })
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({ error: 'Unexpected server response' }))
  if (!res.ok) throw new ApiRequestError(res.status, data as ApiError)
  return data as T
}

export const api = {
  me: () => call<{ user: PublicUser }>('GET', '/auth/me'),
  signup: (input: SignupInput) => call<{ user: PublicUser }>('POST', '/auth/signup', input),
  login: (input: LoginInput) => call<{ user: PublicUser }>('POST', '/auth/login', input),
  logout: () => call<void>('POST', '/auth/logout'),
}
