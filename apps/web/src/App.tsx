import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AuthProvider, useAuth } from './auth.tsx'
import { AuthForm } from './pages/AuthForm.tsx'
import { Home } from './pages/Home.tsx'

/** Only for signed-in users: everyone else goes to the login page. */
function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  if (user === undefined) return <p className="loading">Loading…</p>
  return user ? children : <Navigate to="/login" replace />
}

/** Only for signed-out users: someone already signed in goes home. */
function SignedOut({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  if (user === undefined) return <p className="loading">Loading…</p>
  return user ? <Navigate to="/" replace /> : children
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<SignedIn><Home /></SignedIn>} />
          <Route path="/login" element={<SignedOut><AuthForm key="login" mode="login" /></SignedOut>} />
          <Route path="/signup" element={<SignedOut><AuthForm key="signup" mode="signup" /></SignedOut>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
