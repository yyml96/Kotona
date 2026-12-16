import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router'
import { AuthProvider, useAuth } from './auth.tsx'
import { CostsPage } from './pages/CostsPage.tsx'
import { ChoresPage } from './pages/ChoresPage.tsx'
import { AuthForm } from './pages/AuthForm.tsx'
import { Home } from './pages/Home.tsx'
import { HouseholdLayout } from './pages/HouseholdLayout.tsx'
import { MembersPage } from './pages/MembersPage.tsx'
import { ShoppingPage } from './pages/ShoppingPage.tsx'
import { InvitePage } from './pages/InvitePage.tsx'
import { safeNext } from './next.ts'

/** Only for signed-in users: everyone else goes to the login page. */
function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const location = useLocation()
  if (user === undefined) return <p className="loading">Loading…</p>
  if (user) return children
  // Come back here after logging in.
  const next = location.pathname === '/' ? '' : `?next=${encodeURIComponent(location.pathname)}`
  return <Navigate to={`/login${next}`} replace />
}

/** Only for signed-out users: someone already signed in goes on to ?next= or home. */
function SignedOut({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [params] = useSearchParams()
  if (user === undefined) return <p className="loading">Loading…</p>
  return user ? <Navigate to={safeNext(params.get('next'))} replace /> : children
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<SignedIn><Home /></SignedIn>} />
          <Route path="/households/:householdId" element={<SignedIn><HouseholdLayout /></SignedIn>}>
            <Route index element={<ShoppingPage />} />
            <Route path="chores" element={<ChoresPage />} />
            <Route path="costs" element={<CostsPage />} />
            <Route path="members" element={<MembersPage />} />
          </Route>
          <Route path="/invite/:token" element={<InvitePage />} />
          <Route path="/login" element={<SignedOut><AuthForm key="login" mode="login" /></SignedOut>} />
          <Route path="/signup" element={<SignedOut><AuthForm key="signup" mode="signup" /></SignedOut>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
