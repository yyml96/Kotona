import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import type { InvitePreview } from '@kotona/shared'
import { api, errorMessage } from '../api.ts'
import { useAuth } from '../auth.tsx'
import { TopBar } from '../components/TopBar.tsx'

/** /invite/:token: works signed in or out, so a new flatmate can sign up from the link. */
export function InvitePage() {
  const { token = '' } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [invite, setInvite] = useState<InvitePreview>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // Load again after logging in, so "already a member" is known.
  useEffect(() => {
    if (user === undefined) return
    api.previewInvite(token).then(
      (res) => setInvite(res.invite),
      (err) => setError(errorMessage(err)),
    )
  }, [token, user])

  async function accept() {
    setBusy(true)
    try {
      const res = await api.acceptInvite(token)
      navigate(`/households/${res.householdId}`, { replace: true })
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  if (invite?.alreadyMember) return <Navigate to={`/households/${invite.householdId}`} replace />
  const next = encodeURIComponent(`/invite/${token}`)

  return (
    <>
      <TopBar />
      <main className="auth">
        {error && (
          <div className="card">
            <h1>Invite not found</h1>
            <p className="muted">{error}</p>
            <p className="muted">Ask whoever sent it for a new link.</p>
          </div>
        )}
        {!invite && !error && <p className="loading">Loading…</p>}
        {invite && (
          <div className="card">
            <p className="muted">{invite.invitedBy} invited you to join</p>
            <h1>{invite.householdName}</h1>
            <p className="muted">
              {invite.memberCount} {invite.memberCount === 1 ? 'person lives' : 'people live'} here
              on Kotona.
            </p>
            {user ? (
              <button className="primary" onClick={accept} disabled={busy}>
                {busy ? 'Joining…' : `Join as ${user.name}`}
              </button>
            ) : (
              <>
                <Link className="button primary" to={`/signup?next=${next}`}>
                  Create an account to join
                </Link>
                <p className="switch">
                  Already have an account? <Link to={`/login?next=${next}`}>Log in</Link>
                </p>
              </>
            )}
          </div>
        )}
      </main>
    </>
  )
}
