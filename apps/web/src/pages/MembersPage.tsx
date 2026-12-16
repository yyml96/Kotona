import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import type { Invite, Member } from '@kotona/shared'
import { api, errorMessage } from '../api.ts'
import { useAuth } from '../auth.tsx'
import { useHousehold } from './HouseholdLayout.tsx'

const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

/** /households/:id/members: who lives here, invite links, leaving. */
export function MembersPage() {
  const { household, reload } = useHousehold()
  const householdId = household.id
  const { user } = useAuth()
  const navigate = useNavigate()
  const [invites, setInvites] = useState<Invite[]>([])
  const [error, setError] = useState('')
  const [newLink, setNewLink] = useState('')
  const [copied, setCopied] = useState(false)

  const isAdmin = household.myRole === 'ADMIN'

  const loadInvites = useCallback(async () => {
    if (isAdmin) setInvites((await api.invites(householdId)).invites)
  }, [householdId, isAdmin])

  useEffect(() => {
    loadInvites().catch((err) => setError(errorMessage(err)))
  }, [loadInvites])

  /** Run an action, show its error if it fails, then reload what's on screen. */
  async function act(action: () => Promise<unknown>) {
    setError('')
    try {
      await action()
    } catch (err) {
      setError(errorMessage(err))
    }
    await Promise.all([reload(), loadInvites()])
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
    if (!confirm(`Remove ${member.name} from ${household.name}?`)) return
    await act(() => api.removeMember(householdId, member.id))
  }

  async function leave() {
    const alone = household.members.length === 1
    const question = alone
      ? `You're the only member, so leaving deletes ${household.name}. Continue?`
      : `Leave ${household.name}?`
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
    if (!confirm(`Delete ${household.name} for everyone? This can't be undone.`)) return
    try {
      await api.deleteHousehold(householdId)
      navigate('/', { replace: true })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <>
      {error && <p className="form-error" role="alert">{error}</p>}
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
  )
}
