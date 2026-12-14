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
