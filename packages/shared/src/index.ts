// Shapes of data shared by the API and the web app.
// The API checks every request against these schemas, and the web app
// uses the same ones for its forms, so both sides always agree.
import { z } from 'zod'

export const signupSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(60),
  email: z.email('Enter a valid email address').trim().toLowerCase(),
  password: z
    .string()
    .min(10, 'Use at least 10 characters')
    .max(200, 'Use at most 200 characters'),
})
export type SignupInput = z.infer<typeof signupSchema>

export const loginSchema = z.object({
  email: z.email('Enter a valid email address').trim().toLowerCase(),
  password: z.string().min(1, 'Enter your password'),
})
export type LoginInput = z.infer<typeof loginSchema>

/** A user as the API sends it to the browser: never includes the password hash. */
export type PublicUser = {
  id: string
  name: string
  email: string
}

/** Every error response from the API has this shape. */
export type ApiError = {
  error: string
  fields?: Record<string, string>
}

// ---- Households ----

export const roles = ['ADMIN', 'MEMBER'] as const
export type Role = (typeof roles)[number]

export const householdNameSchema = z.object({
  name: z.string().trim().min(1, 'Give the household a name').max(60, 'Use at most 60 characters'),
})
export type HouseholdNameInput = z.infer<typeof householdNameSchema>

export const updateMemberSchema = z.object({
  role: z.enum(roles),
})
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>

/** One row in "my households". */
export type HouseholdSummary = {
  id: string
  name: string
  myRole: Role
  memberCount: number
}

export type Member = {
  id: string
  name: string
  email: string
  role: Role
  joinedAt: string
}

export type HouseholdDetail = {
  id: string
  name: string
  myRole: Role
  members: Member[]
}

/** An invite link as admins see it in the list. The token itself is only shown once. */
export type Invite = {
  id: string
  createdBy: string
  expiresAt: string
}

/** What someone opening an invite link sees before joining. */
export type InvitePreview = {
  householdId: string
  householdName: string
  invitedBy: string
  memberCount: number
  /** Only set when the visitor is signed in. */
  alreadyMember?: boolean
}

// ---- Shopping list ----

const quantity = z
  .string()
  .trim()
  .max(30, 'Use at most 30 characters')
  // An empty box means "no quantity".
  .transform((q) => q || null)

export const addItemSchema = z.object({
  name: z.string().trim().min(1, 'What do you need?').max(80, 'Use at most 80 characters'),
  quantity: quantity.nullish(),
})
export type AddItemInput = z.input<typeof addItemSchema>

export const updateItemSchema = addItemSchema
  .extend({ checked: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change')
export type UpdateItemInput = z.input<typeof updateItemSchema>

export type ShoppingItem = {
  id: string
  name: string
  quantity: string | null
  checked: boolean
  addedBy: string | null
  checkedBy: string | null
  createdAt: string
  /** Used to ignore an older copy of an item that arrives after a newer one. */
  updatedAt: string
}

// ---- Chores ----

/** A calendar day as "YYYY-MM-DD". Days have no time zone, so they never shift. */
export const daySchema = z.iso.date('Pick a date')

const choreFields = {
  title: z.string().trim().min(1, 'Name the chore').max(60, 'Use at most 60 characters'),
  intervalDays: z.coerce
    .number('Enter a number of days')
    .int('Use whole days')
    .min(1, 'At least every day')
    .max(365, 'At most once a year'),
  /** The people it rotates between, in order. The first one starts. */
  participantIds: z
    .array(z.uuid())
    .min(1, 'Pick at least one person')
    .max(30)
    .refine((ids) => new Set(ids).size === ids.length, 'Each person can only be in once'),
}

export const createChoreSchema = z.object({ ...choreFields, dueOn: daySchema })
export type CreateChoreInput = z.input<typeof createChoreSchema>

export const updateChoreSchema = z
  .object({ ...choreFields, dueOn: daySchema })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change')
export type UpdateChoreInput = z.input<typeof updateChoreSchema>

export const completeChoreSchema = z.object({
  /** The turn you saw on screen; if someone already did it, the API answers 409. */
  turn: z.number().int().min(0),
  /** Your local "today": the next due date is counted from it. */
  completedOn: daySchema,
})
export type CompleteChoreInput = z.infer<typeof completeChoreSchema>

export type Person = { id: string; name: string }

export type Chore = {
  id: string
  title: string
  intervalDays: number
  dueOn: string
  turn: number
  /** Whose turn it is. Null only if nobody is left in the rotation. */
  assignee: Person | null
  /** Everyone it rotates between, in order. */
  rotation: Person[]
  lastDone: { by: string | null; on: string } | null
  updatedAt: string
}

// ---- Live updates (Socket.IO) ----
// Typed events: Socket.IO checks both sides against these at compile time.

export type JoinResult = { ok: true } | { ok: false; error: string }

export interface ServerToClientEvents {
  'item:saved': (householdId: string, item: ShoppingItem) => void
  'item:removed': (householdId: string, itemId: string) => void
  'items:cleared': (householdId: string, itemIds: string[]) => void
  'chore:saved': (householdId: string, chore: Chore) => void
  'chore:removed': (householdId: string, choreId: string) => void
  /** You were removed from the household, or it was deleted. */
  'household:gone': (householdId: string) => void
}

export interface ClientToServerEvents {
  'household:join': (householdId: string, done: (result: JoinResult) => void) => void
  'household:leave': (householdId: string) => void
}
