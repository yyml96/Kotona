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

// ---- Shared costs ----
// Money is always whole cents (integers): 0.1 + 0.2 is not 0.3 in floating point.

export const CURRENCY = 'EUR'

/** "12", "12.5", "12,50" or "1 200,00" → cents, or null if it isn't an amount. */
export function parseAmount(text: string): number | null {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(text.replace(/[\s\u00a0€]/g, ''))
  if (!match) return null
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}

/** Split `cents` between people as evenly as cents allow; the first ones get the odd cents. */
export function splitEvenly(cents: number, count: number): number[] {
  const base = Math.floor(cents / count)
  const extra = cents - base * count
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0))
}

const cents = (what: string) =>
  z
    .number(`Enter ${what}`)
    .int('Use whole cents')
    .min(1, `${what[0]!.toUpperCase()}${what.slice(1)} must be more than zero`)
    .max(100_000_000, 'That is more than €1,000,000')

const people = z
  .array(z.uuid())
  .min(1, 'Pick at least one person')
  .max(30)
  .refine((ids) => new Set(ids).size === ids.length, 'Each person can only be in once')

export const addExpenseSchema = z.object({
  description: z.string().trim().min(1, 'What was it for?').max(80, 'Use at most 80 characters'),
  amountCents: cents('an amount'),
  paidById: z.uuid('Who paid?'),
  /** Split evenly between these people. Shares are stored per person, so other splits can come later. */
  splitBetween: people,
  spentOn: daySchema,
})
export type AddExpenseInput = z.infer<typeof addExpenseSchema>

export const addPaymentSchema = z
  .object({
    fromId: z.uuid(),
    toId: z.uuid(),
    amountCents: cents('an amount'),
    paidOn: daySchema,
  })
  .refine((p) => p.fromId !== p.toId, { message: "You can't pay yourself", path: ['toId'] })
export type AddPaymentInput = z.infer<typeof addPaymentSchema>

export type Expense = {
  id: string
  description: string
  amountCents: number
  paidBy: Person
  shares: { person: Person; amountCents: number }[]
  spentOn: string
  addedBy: string
  createdAt: string
}

export type Payment = {
  id: string
  from: Person
  to: Person
  amountCents: number
  paidOn: string
  addedBy: string
  createdAt: string
}

/** Positive: the household owes this person. Negative: they owe the household. */
export type Balance = { person: Person; cents: number }

/** One payment in the settle-up plan. */
export type Transfer = { from: Person; to: Person; cents: number }

export type Costs = {
  balances: Balance[]
  settleUp: Transfer[]
  expenses: Expense[]
  payments: Payment[]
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
  /** Something about money changed: balances depend on everything, so reload costs. */
  'costs:changed': (householdId: string) => void
  /** You were removed from the household, or it was deleted. */
  'household:gone': (householdId: string) => void
}

export interface ClientToServerEvents {
  'household:join': (householdId: string, done: (result: JoinResult) => void) => void
  'household:leave': (householdId: string) => void
}
