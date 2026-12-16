import { Link } from 'react-router'
import { api } from '../api.ts'
import { useAuth } from '../auth.tsx'

export function TopBar() {
  const { user } = useAuth()

  async function logout() {
    await api.logout()
    // A full page load, not a client-side navigation: it wipes everything the
    // previous user had loaded in memory, and goes to a plain login page
    // (no "?next=" back to this household for whoever logs in next).
    window.location.replace('/login')
  }

  return (
    <header className="topbar">
      <Link to="/" className="brand small">
        <img src="/favicon.svg" alt="" width={28} height={28} />
        <span>Kotona</span>
      </Link>
      {user && (
        <button className="link" onClick={logout}>
          Log out
        </button>
      )}
    </header>
  )
}
