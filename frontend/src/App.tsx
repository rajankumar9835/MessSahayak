import { useEffect, useState } from 'react'
import { Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { CalendarDays, ClipboardCheck, UtensilsCrossed, LayoutDashboard, LogOut, Menu, Receipt, Settings as Cog, Users, Wallet } from 'lucide-react'
import { useMe } from './hooks/useAuth'
import { logout } from './api/auth.api'
import Dashboard from './features/dashboard/Dashboard'
import Students from './features/students/Students'
import Login from './features/auth/Login'
import AdminConsole from './features/admin/AdminConsole'
import StudentDetail from './features/students/StudentDetail'
import Billing from './features/billing/Billing'
import Payments from './features/payments/Payments'
import SettingsPage from './features/settings/SettingsPage'
import TodayAttendance from './features/attendance/TodayAttendance'

function Gate() {
  const qc = useQueryClient()
  const { data, isLoading } = useMe()
  useEffect(() => {
    const h = () => qc.setQueryData(['me'], null)
    window.addEventListener('auth:expired', h); return () => window.removeEventListener('auth:expired', h)
  }, [qc])
  if (isLoading) return <div className="p-8 text-slate-500">Loading…</div>
  return data ? <Outlet /> : <Navigate to="/login" replace />
}

const NAV = [{ to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/students', label: 'Students', icon: Users },
  { to: '/attendance', label: "Today's Attendance", icon: ClipboardCheck },
  { to: '/billing', label: 'Monthly Billing', icon: Receipt },
  { to: '/payments', label: 'Payments', icon: Wallet },
  { to: '/settings', label: 'Settings', icon: Cog }]

function Layout() {
  const { data: user } = useMe()
  const qc = useQueryClient(); const nav = useNavigate(); const [open, setOpen] = useState(false)
  const out = async () => { await logout(); qc.clear(); nav('/login') }
  return (
    <div className="min-h-dvh md:flex">
      <aside className={`${open ? 'block' : 'hidden'} md:block fixed md:static inset-y-0 left-0 z-30 w-60 bg-[#0b1437] text-slate-100 p-4`}>
        <div className="flex items-center gap-2 font-bold text-xl mb-6"><UtensilsCrossed className="text-amber-400" size={24} />MessMate</div>
        <nav className="space-y-1">{NAV.map(n => (
          <NavLink key={n.to} to={n.to} onClick={() => setOpen(false)}
            className={({ isActive }) => `flex items-center gap-2 rounded-lg px-3 py-2 ${isActive ? 'bg-blue-600' : 'hover:bg-white/10'}`}>
            <n.icon size={18} />{n.label}</NavLink>))}</nav>
      </aside>
      {open && <div className="fixed inset-0 z-20 bg-black/40 md:hidden" onClick={() => setOpen(false)} />}
      <div className="flex-1 min-w-0">
        <header className="h-14 bg-white border-b flex items-center justify-between px-4">
          <button className="md:hidden p-2" aria-label="Open menu" onClick={() => setOpen(o => !o)}><Menu /></button>
          <span className="hidden md:block" />
          <div className="flex items-center gap-3 text-sm"><span className="hidden sm:flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5"><CalendarDays size={16} />{new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}</span>
            <span className="h-8 w-8 rounded-full bg-blue-100 text-blue-800 grid place-items-center font-semibold">{user?.name?.[0]}</span><span className="hidden sm:inline">{user?.name}</span>
            <button onClick={out} className="flex items-center gap-1 rounded-lg border px-3 py-1.5 hover:bg-slate-50"><LogOut size={16} />Logout</button></div>
        </header>
        <main><Outlet /></main>
      </div>
    </div>)
}

function OwnerArea() {
  const me = useMe().data
  return me?.role === 'admin' ? <Navigate to="/admin" replace /> : <Layout />
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Gate />}><Route path="/admin" element={<AdminConsole />} /><Route element={<OwnerArea />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/attendance" element={<TodayAttendance />} />
        <Route path="/students" element={<Students />} />
        <Route path="/students/:id" element={<StudentDetail />} />
        <Route path="/billing" element={<Billing />} />
        <Route path="/payments" element={<Payments />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route></Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>)
}
