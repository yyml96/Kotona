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
