import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { PublicUser } from '@kotona/shared'
import { api } from './api.ts'

type AuthState = {
  /** undefined while we're still asking the API, null when signed out. */
  user: PublicUser | null | undefined
  setUser: (user: PublicUser | null) => void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null | undefined>(undefined)

  useEffect(() => {
    api.me().then(
      (res) => setUser(res.user),
      () => setUser(null),
    )
  }, [])

  return <AuthContext.Provider value={{ user, setUser }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
