import { QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query'
import { Activity, LogOut } from 'lucide-react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { client, request, session, sessionKey, signOut } from './api'
import { Retry } from './components/Feedback'
import { Auth } from './pages/Auth'
import { Services } from './pages/Services'
import { Dashboard } from './pages/Dashboard'
import { Detail } from './pages/Detail'
import { Incidents } from './pages/Incidents'
import { IncidentPage } from './pages/IncidentPage'
import { PublicStatus } from './pages/PublicStatus'
import './style.css'

function Brand() {
  return <span className="brand"><Activity aria-hidden="true" size={25} strokeWidth={2.6} />Pulse</span>
}

function App() {
  const user = useQuery({ queryKey: sessionKey, queryFn: session, staleTime: Infinity })
  const logout = useMutation({ mutationFn: () => request('/auth/logout', {}), onSuccess: signOut })
  if (user.isPending) return <main role="status">Loading Pulse…</main>
  if (user.isError) return <main><Retry query={user} /></main>
  if (!user.data) return <main className="auth">
    <Brand />
    <Routes>
      <Route path="/login" element={<Auth key="login" />} />
      <Route path="/register" element={<Auth key="register" register />} />
      <Route path="*" element={<Navigate replace to="/login" />} />
    </Routes>
  </main>
  return <>
    <header><nav>
      <Link to="/dashboard" aria-label="Pulse home"><Brand /></Link>
      <div className="nav-tabs">
        <NavLink to="/dashboard">Dashboard</NavLink>
        <NavLink to="/services">Services</NavLink>
        <NavLink to="/incidents">Incidents</NavLink>
      </div>
      <span className="ml-auto truncate text-sm max-sm:hidden">{user.data.email}</span>
      <button className="secondary max-sm:ml-auto" disabled={logout.isPending}
        onClick={() => logout.mutate()}><LogOut size={16} />Sign out</button>
    </nav></header>
    <main>
      {logout.error && <p role="alert">{logout.error.message}</p>}
      <Routes>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/services" element={<Services />} />
        <Route path="/services/:id" element={<Detail />} />
        <Route path="/incidents" element={<Incidents />} />
        <Route path="/incidents/:id" element={<IncidentPage />} />
        <Route path="*" element={<Navigate replace to="/dashboard" />} />
      </Routes>
    </main>
  </>
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}><BrowserRouter>
    <Routes>
      <Route path="/status/:slug" element={<PublicStatus />} />
      <Route path="*" element={<App />} />
    </Routes>
  </BrowserRouter></QueryClientProvider>,
)
