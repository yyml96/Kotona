import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { loginSchema, signupSchema } from '@kotona/shared'
import { api, ApiRequestError } from '../api.ts'
import { useAuth } from '../auth.tsx'
import { safeNext } from '../next.ts'

type Mode = 'login' | 'signup'

const copy = {
  login: {
    title: 'Welcome back',
    submit: 'Log in',
    busy: 'Logging in…',
    switchText: 'New to Kotona?',
    switchLink: 'Create an account',
    switchTo: '/signup',
  },
  signup: {
    title: 'Create your account',
    submit: 'Create account',
    busy: 'Creating account…',
    switchText: 'Already have an account?',
    switchLink: 'Log in',
    switchTo: '/login',
  },
}

export function AuthForm({ mode }: { mode: Mode }) {
  const t = copy[mode]
  const { setUser } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  // Keep ?next= when switching between log in and sign up.
  const switchTo = next === '/' ? t.switchTo : `${t.switchTo}?next=${encodeURIComponent(next)}`
  const [fields, setFields] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const values = Object.fromEntries(new FormData(e.currentTarget))

    // Check in the browser first with the same rules the API uses.
    const parsed = (mode === 'signup' ? signupSchema : loginSchema).safeParse(values)
    if (!parsed.success) {
      const next: Record<string, string> = {}
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message
      setFields(next)
      setFormError('')
      return
    }

    setBusy(true)
    setFields({})
    setFormError('')
    try {
      const res =
        mode === 'signup'
          ? await api.signup(parsed.data as Parameters<typeof api.signup>[0])
          : await api.login(parsed.data)
      setUser(res.user)
      navigate(next, { replace: true })
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setFields(err.fields)
        setFormError(Object.keys(err.fields).length ? '' : err.message)
      } else {
        setFormError('Could not reach the server. Check your connection and try again.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth">
      <div className="brand">
        <img src="/favicon.svg" alt="" width={40} height={40} />
        <span>Kotona</span>
      </div>
      <p className="tagline">Shopping, chores and shared costs for everyone at home.</p>

      <form className="card" onSubmit={onSubmit} noValidate>
        <h1>{t.title}</h1>

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}

        {mode === 'signup' && (
          <Field name="name" label="Your name" autoComplete="name" error={fields.name} />
        )}
        <Field name="email" label="Email" type="email" autoComplete="email" error={fields.email} />
        <Field
          name="password"
          label="Password"
          type="password"
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          hint={mode === 'signup' ? 'At least 10 characters' : undefined}
          error={fields.password}
        />

        <button className="primary" type="submit" disabled={busy}>
          {busy ? t.busy : t.submit}
        </button>
      </form>

      <p className="switch">
        {t.switchText} <Link to={switchTo}>{t.switchLink}</Link>
      </p>
    </main>
  )
}

type FieldProps = {
  name: string
  label: string
  type?: string
  autoComplete?: string
  hint?: string
  error?: string
}

function Field({ name, label, type = 'text', autoComplete, hint, error }: FieldProps) {
  const describedBy = error ? `${name}-error` : hint ? `${name}-hint` : undefined
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <input
        id={name}
        name={name}
        type={type}
        autoComplete={autoComplete}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
      {error ? (
        <p className="field-error" id={`${name}-error`}>
          {error}
        </p>
      ) : (
        hint && (
          <p className="hint" id={`${name}-hint`}>
            {hint}
          </p>
        )
      )}
    </div>
  )
}
