import { api } from '../api.ts'
import { useAuth } from '../auth.tsx'

export function Home() {
  const { user, setUser } = useAuth()

  async function logout() {
    await api.logout()
    setUser(null)
  }

  return (
    <>
      <header className="topbar">
        <div className="brand small">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          <span>Kotona</span>
        </div>
        <button className="link" onClick={logout}>
          Log out
        </button>
      </header>
      <main className="home">
        <h1>Hei, {user?.name}!</h1>
        <div className="card empty">
          <h2>No household yet</h2>
          <p>Soon you'll be able to create a household and invite the people you live with.</p>
        </div>
      </main>
    </>
  )
}
