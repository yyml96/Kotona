import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  householdNameSchema,
  type HouseholdDetail,
  type Invite,
  type Member,
} from '@kotona/shared'
import { api, ApiRequestError, errorMessage } from '../api.ts'
import { useAuth } from '../auth.tsx'
import { TopBar } from '../components/TopBar.tsx'

const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

export function HouseholdPage() {
  const { householdId = '' } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [household, setHousehold] = useState<HouseholdDetail>()
  const [invites, setInvites] = useState<Invite[]>([])
  const [notFound, setNotFound] = useState(false)
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [newLink, setNewLink] = useState('')
  const [copied, setCopied] = useState(false)

  const isAdmin = household?.myRole === 'ADMIN'

  const load = useCallback(async () => {
    try {
      const res = await api.household(householdId)
      setHousehold(res.household)
      if (res.household.myRole === 'ADMIN') {
        setInvites((await api.invites(householdId)).invites)
      }
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 404) setNotFound(true)
      else setError(errorMessage(err))
    }
  }, [householdId])

  useEffect(() => {
    load()
  }, [load])

  /** Run an action, show its error if it fails, then reload what's on screen. */
  async function act(action: () => Promise<unknown>) {
    setError('')
    try {
      await action()
    } catch (err) {
      setError(errorMessage(err))
    }
    await load()
  }

  async function rename(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const parsed = householdNameSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)))
    if (!parsed.success) {
      setError(parsed.error.issues[0]!.message)
      return
    }
    await act(() => api.renameHousehold(householdId, parsed.data.name))
    setRenaming(false)
  }

  async function createInvite() {
    await act(async () => {
      const res = await api.createInvite(householdId)
      setNewLink(`${window.location.origin}/invite/${res.token}`)
      setCopied(false)
    })
  }

  async function copyLink() {
    await navigator.clipboard.writeText(newLink)
    setCopied(true)
  }

  async function remove(member: Member) {
    if (!confirm(`Remove ${member.name} from ${household!.name}?`)) return
    await act(() => api.removeMember(householdId, member.id))
  }

  async function leave() {
    const alone = household!.members.length === 1
    const question = alone
      ? `You're the only member, so leaving deletes ${household!.name}. Continue?`
      : `Leave ${household!.name}?`
    if (!confirm(question)) return
    setError('')
    try {
      await api.removeMember(householdId, user!.id)
      navigate('/', { replace: true })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function deleteHousehold() {
    if (!confirm(`Delete ${household!.name} for everyone? This can't be undone.`)) return
    try {
      await api.deleteHousehold(householdId)
      navigate('/', { replace: true })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  if (notFound) {
    return (
      <>
        <TopBar />
        <main className="page">
          <div className="card">
            <h1>Household not found</h1>
            <p className="muted">It may have been deleted, or you're not a member.</p>
            <Link to="/">Back to your households</Link>
          </div>
        </main>
      </>
    )
  }

  return (
    <>
      <TopBar />
      <main className="page">
        <Link to="/" className="back">← Your households</Link>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!household && !error && <p className="loading">Loading…</p>}

        {household && (
          <>
            {renaming ? (
              <form className="inline-form" onSubmit={rename}>
                <label htmlFor="name" className="visually-hidden">Household name</label>
                <input id="name" name="name" defaultValue={household.name} autoFocus />
                <button className="small-button" type="submit">Save</button>
                <button className="link" type="button" onClick={() => setRenaming(false)}>
                  Cancel
                </button>
              </form>
            ) : (
              <div className="title-row">
                <h1>{household.name}</h1>
                {isAdmin && (
                  <button className="link" onClick={() => setRenaming(true)}>Rename</button>
                )}
              </div>
            )}

            <section className="card" aria-labelledby="members">
              <h2 id="members">Members</h2>
              <ul className="members">
                {household.members.map((m) => (
                  <li key={m.id}>
                    <div>
                      <span className="row-title">
                        {m.name}
                        {m.id === user?.id && <span className="muted"> (you)</span>}
                      </span>
                      <span className="muted small">{m.email}</span>
                    </div>
                    <span className={`badge ${m.role === 'ADMIN' ? 'admin' : ''}`}>
                      {m.role === 'ADMIN' ? 'Admin' : 'Member'}
                    </span>
                    {isAdmin && m.id !== user?.id && (
                      <span className="actions">
                        <button
                          className="link"
                          onClick={() =>
                            act(() =>
                              api.setRole(householdId, m.id, m.role === 'ADMIN' ? 'MEMBER' : 'ADMIN'),
                            )
                          }
                        >
                          {m.role === 'ADMIN' ? 'Make member' : 'Make admin'}
                        </button>
                        <button className="link danger" onClick={() => remove(m)}>
                          Remove
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            {isAdmin && (
              <section className="card" aria-labelledby="invite">
                <h2 id="invite">Invite people</h2>
                <p className="muted">
                  Anyone with a link can join for 7 days. Send it only to the people you live with.
                </p>
                {newLink && (
                  <div className="invite-link">
                    <label htmlFor="link" className="visually-hidden">Invite link</label>
                    <input id="link" readOnly value={newLink} onFocus={(e) => e.target.select()} />
                    <button className="small-button" onClick={copyLink}>
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                )}
                <button className="primary" onClick={createInvite}>
                  {newLink ? 'Make another link' : 'Make an invite link'}
                </button>
                {invites.length > 0 && (
                  <>
                    <h3>Active links</h3>
                    <ul className="members">
                      {invites.map((i) => (
                        <li key={i.id}>
                          <span className="muted">
                            Made by {i.createdBy} · expires {dateFormat.format(new Date(i.expiresAt))}
                          </span>
                          <button
                            className="link danger"
                            onClick={() => act(() => api.revokeInvite(householdId, i.id))}
                          >
                            Cancel link
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            )}

            <section className="danger-zone">
              <button className="link danger" onClick={leave}>Leave household</button>
              {isAdmin && (
                <button className="link danger" onClick={deleteHousehold}>
                  Delete household
                </button>
              )}
            </section>
          </>
        )}
      </main>
    </>
  )
}
