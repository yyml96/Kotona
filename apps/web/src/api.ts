import type {
  AddItemInput,
  ApiError,
  HouseholdDetail,
  HouseholdSummary,
  Invite,
  InvitePreview,
  LoginInput,
  PublicUser,
  Role,
  ShoppingItem,
  SignupInput,
  UpdateItemInput,
} from '@kotona/shared'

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

  households: () => call<{ households: HouseholdSummary[] }>('GET', '/households'),
  createHousehold: (name: string) =>
    call<{ household: { id: string; name: string } }>('POST', '/households', { name }),
  household: (id: string) => call<{ household: HouseholdDetail }>('GET', `/households/${id}`),
  renameHousehold: (id: string, name: string) => call<unknown>('PATCH', `/households/${id}`, { name }),
  deleteHousehold: (id: string) => call<void>('DELETE', `/households/${id}`),
  setRole: (id: string, userId: string, role: Role) =>
    call<void>('PATCH', `/households/${id}/members/${userId}`, { role }),
  removeMember: (id: string, userId: string) =>
    call<void>('DELETE', `/households/${id}/members/${userId}`),

  invites: (id: string) => call<{ invites: Invite[] }>('GET', `/households/${id}/invites`),
  createInvite: (id: string) =>
    call<{ invite: Invite; token: string }>('POST', `/households/${id}/invites`),
  revokeInvite: (id: string, inviteId: string) =>
    call<void>('DELETE', `/households/${id}/invites/${inviteId}`),
  items: (id: string) => call<{ items: ShoppingItem[] }>('GET', `/households/${id}/items`),
  addItem: (id: string, input: AddItemInput) =>
    call<{ item: ShoppingItem }>('POST', `/households/${id}/items`, input),
  updateItem: (id: string, itemId: string, input: UpdateItemInput) =>
    call<{ item: ShoppingItem }>('PATCH', `/households/${id}/items/${itemId}`, input),
  removeItem: (id: string, itemId: string) =>
    call<void>('DELETE', `/households/${id}/items/${itemId}`),
  clearChecked: (id: string) =>
    call<{ removed: number }>('DELETE', `/households/${id}/items/checked`),

  previewInvite: (token: string) =>
    call<{ invite: InvitePreview }>('GET', `/invites/${encodeURIComponent(token)}`),
  acceptInvite: (token: string) =>
    call<{ householdId: string }>('POST', `/invites/${encodeURIComponent(token)}/accept`),
}

/** The message to show for a failed call. */
export const errorMessage = (err: unknown) =>
  err instanceof ApiRequestError
    ? err.message
    : 'Could not reach the server. Check your connection and try again.'
