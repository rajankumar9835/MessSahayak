import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Check, ClipboardCheck, Hourglass, Pause, Plus, Users, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { getSummary } from '../../api/dashboard.api'
import { useMe } from '../../hooks/useAuth'
import { formatINR } from '../../lib/money'

const Stat = ({ icon, tint, label, value }: { icon: ReactNode; tint: string; label: string; value?: number }) => (
  <div className="rounded-xl border bg-white p-4"><div className={`h-11 w-11 rounded-full grid place-items-center ${tint}`}>{icon}</div>
    <div className="mt-3 text-slate-600">{label}</div>
    {value === undefined ? <div className="h-9 mt-1 w-20 bg-slate-100 rounded animate-pulse" /> : <div className="text-3xl font-bold">{value}</div>}</div>)

export default function Dashboard() {
  const me = useMe().data; const q = useQuery({ queryKey: ['dashboard'], queryFn: () => getSummary() }); const d = q.data
  const bars = d ? [['Breakfast', d.breakfastCount], ['Lunch', d.lunchCount], ['Dinner', d.dinnerCount]] as const : []
  const max = Math.max(1, ...bars.map(b => b[1]))
  const money = [['Expected amount', d?.monthEstimatedBill, ''], ['Collected', d?.paymentsThisMonth, ''], ['Outstanding', d?.totalOutstanding, 'text-red-600']] as const
  return (
    <div className="p-4 space-y-4 max-w-5xl">
      <div className="rounded-xl border bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Welcome back, {me?.name ?? 'Owner'}!</h1><p className="text-slate-600">Here’s today’s mess overview</p></div>
        <div className="flex gap-2"><Link to="/attendance" className="h-11 px-4 rounded-lg bg-blue-600 text-white flex items-center gap-2"><ClipboardCheck size={18} />Mark Today’s Attendance</Link>
          <Link to="/students" className="h-11 px-4 rounded-lg border border-blue-600 text-blue-700 flex items-center gap-2"><Plus size={18} />Add Student</Link></div></div>
      {q.isError && <div role="alert" className="rounded-lg bg-red-50 text-red-700 p-3">{(q.error as Error).message} <button className="underline" onClick={() => q.refetch()}>Retry</button></div>}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Stat icon={<Users />} tint="bg-emerald-100 text-emerald-700" label="Total Students" value={d?.activeStudents} />
        <Stat icon={<Check />} tint="bg-emerald-100 text-emerald-700" label="Ate Today" value={d?.ateToday} />
        <Stat icon={<X />} tint="bg-red-100 text-red-700" label="Not Eaten Today" value={d?.notEatenToday} />
        <Stat icon={<Pause />} tint="bg-yellow-100 text-yellow-700" label="Mess Off Today" value={d?.offToday} />
        <Stat icon={<Hourglass />} tint="bg-amber-100 text-amber-700" label="Not Marked Yet" value={d?.pendingToday} /></div>
      <div className="grid md:grid-cols-2 gap-3">
        {d?.monthEstimatedBill !== undefined && <div className="rounded-xl border bg-white p-4"><h2 className="font-semibold mb-3">This Month’s Collection</h2>
          <div className="grid grid-cols-3 gap-2">{money.map(([l, v, c]) => <div key={l}><div className="text-sm text-slate-500">{l}</div><div className={`text-xl font-bold ${c}`}>{v === undefined ? '–' : formatINR(v)}</div></div>)}</div></div>}
        <div className="rounded-xl border bg-white p-4"><h2 className="font-semibold mb-3">Meals eaten today</h2><div className="space-y-2">{bars.map(([l, n]) => (
          <div key={l} className="flex items-center gap-3 text-sm"><span className="w-20">{l}</span><div className="flex-1 bg-blue-50 rounded h-5"><div className="bg-blue-500 h-5 rounded" style={{ width: `${(n / max) * 100}%` }} /></div><span className="w-10 text-right tabular-nums">{n}</span></div>))}</div></div></div>
    </div>)
}
