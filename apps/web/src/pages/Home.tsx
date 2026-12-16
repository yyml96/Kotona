import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { householdNameSchema, type HouseholdSummary } from '@kotona/shared'
import { api, errorMessage } from '../api.ts'
import { useAuth } from '../auth.tsx'
import { TopBar } from '../components/TopBar.tsx'

export function Home() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [households, setHouseholds] = useState<HouseholdSummary[]>()
  const [loadError, setLoadError] = useState('')
  const [nameError, setNameError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.households().then(
      (res) => setHouseholds(res.households),
      (err) => setLoadError(errorMessage(err)),
    )
  }, [])

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const parsed = householdNameSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)))
    if (!parsed.success) {
      setNameError(parsed.error.issues[0]!.message)
      return
    }
    setBusy(true)
    setNameError('')
    try {
      const res = await api.createHousehold(parsed.data.name)
      navigate(`/households/${res.household.id}`)
    } catch (err) {
      setNameError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <>
      <TopBar />
      <main className="page">
        <h1>Hei, {user?.name}!</h1>

        {loadError && <p className="form-error" role="alert">{loadError}</p>}
        {!households && !loadError && <p className="loading">Loading…</p>}

        {households && households.length > 0 && (
          <section aria-labelledby="your-households">
            <h2 id="your-households">Your households</h2>
            <ul className="list">
              {households.map((h) => (
                <li key={h.id}>
                  <Link to={`/households/${h.id}`} className="card row-link">
                    <span className="row-title">{h.name}</span>
                    <span className="muted">
                      {h.memberCount} {h.memberCount === 1 ? 'person' : 'people'}
                      {h.myRole === 'ADMIN' && ' · admin'}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {households && (
          <form className="card" onSubmit={create} noValidate>
            <h2>{households.length ? 'Create another household' : 'Create your household'}</h2>
            {households.length === 0 && (
              <p className="muted">
                Start one for your home, then invite the people you live with. Got an invite link
                instead? Just open it.
              </p>
            )}
            <div className="field">
              <label htmlFor="name">Name</label>
              <input
                id="name"
                name="name"
                placeholder="Flat 4B"
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? 'name-error' : undefined}
              />
              {nameError && <p className="field-error" id="name-error">{nameError}</p>}
            </div>
            <button className="primary" type="submit" disabled={busy}>
              {busy ? 'Creating…' : 'Create household'}
            </button>
          </form>
        )}
      </main>
    </>
  )
}
