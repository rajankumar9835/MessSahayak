import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { getStudent } from '../../api/students.api'
import { getStudentMonth, putDaily, type CalDay } from '../../api/attendance.api'
import { finalize, generate, previewMonth, setClearance } from '../../api/billing.api'
import { createPayment, listPayments } from '../../api/payments.api'
import { MEALS, type Invoice, type Meal, type MealStatus } from '../../api/types'
import { useMe } from '../../hooks/useAuth'
import { todayIST } from '../../lib/dates'
import { formatINR, rupeesToPaise } from '../../lib/money'
import { syncAll } from '../../lib/sync'
import Modal from '../../components/Modal'
import NeedsBackend from '../../components/NeedsBackend'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const uuid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`)
const CELL: Record<string, string> = { attended: 'bg-emerald-100 text-emerald-900 border-emerald-300', absent: 'bg-red-100 text-red-900 border-red-300', incomplete: 'bg-orange-100 text-orange-900 border-orange-300', off: 'bg-yellow-100 text-yellow-900 border-yellow-300', not_recorded: 'bg-white border-dashed border-slate-300' }
const MARK: Record<string, string> = { attended: '✓', absent: '✗', incomplete: '!', off: 'OFF', not_recorded: '–' }
const btn = 'h-12 rounded-lg border px-4 text-base'; const primary = 'h-12 rounded-lg bg-blue-600 text-white px-4 disabled:opacity-50'

function DaySheet({ id, d, onClose, onSaved }: { id: string; d: CalDay; onClose: () => void; onSaved: () => void }) {
  const m = useMutation({
    mutationFn: (v: { meal: Meal | 'all'; s: MealStatus }) => putDaily(id, d.date, { ...(v.meal === 'all' ? { breakfast: v.s, lunch: v.s, dinner: v.s } : { [v.meal]: v.s }), version: d.version }),
    onSuccess: () => { onSaved(); onClose() } })
  const OPT = [['ate', 'Ate', 'bg-emerald-600'], ['absent', 'Absent', 'bg-red-600'], ['off', 'Off', 'bg-yellow-500']] as const
  const row = (label: string, meal: Meal | 'all') => {
    const cur = meal === 'all' ? (d.breakfast === d.lunch && d.lunch === d.dinner ? d.breakfast : null) : d[meal]
    return (
      <div key={label} className={`flex items-center justify-between gap-2 ${meal === 'all' ? 'pb-3 border-b' : ''}`}>
        <span className={`w-24 ${meal === 'all' ? 'font-semibold' : ''}`}>{label}</span>
        <div className="flex gap-1">{OPT.map(([s, text, on]) => (
          <button key={s} disabled={m.isPending} aria-pressed={cur === s} onClick={() => m.mutate({ meal, s: cur === s ? 'not_marked' : s })}
            className={`h-12 min-w-[72px] rounded-lg border text-sm ${cur === s ? `${on} text-white` : 'bg-white'}`}>{text}</button>))}</div></div>)
  }
  return (
    <Modal title={d.date} onClose={onClose}>
      <div className="space-y-3">{row('All meals', 'all')}{MEALS.map(meal => row(cap(meal), meal))}
        <p className="text-xs text-slate-500">Tap a selected button again to clear it. Off = mess closed: no meal charge and no service charge.</p>
        {m.isError && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded p-2">{msg(m.error)}</p>}
        <button onClick={onClose} className={`${btn} w-full`}>Close</button></div></Modal>)
}

function PayDialog({ inv, full, onClose, onDone }: { inv: Invoice; full: boolean; onClose: () => void; onDone: () => void }) {
  const key = useRef(uuid()).current
  const [amt, setAmt] = useState(full ? String(inv.balanceDue / 100) : ''); const [method, setMethod] = useState('cash'); const [date, setDate] = useState(todayIST()); const [ref, setRef] = useState('')
  const p = rupeesToPaise(amt); const bad = !/^\d+(\.\d{1,2})?$/.test(amt) || p < 1 || p > inv.balanceDue
  const m = useMutation({ mutationFn: () => createPayment({ studentId: inv.studentId, invoiceId: inv.id, amount: p, method, paymentDate: date, reference: ref || undefined, idempotencyKey: key }), onSuccess: onDone })
  const inp = 'mt-1 w-full h-12 rounded-lg border px-3 text-base'
  return (
    <Modal title={full ? 'Mark as paid' : 'Mark as partially paid'} onClose={onClose}><div className="space-y-3">
      <p className="text-sm">Outstanding: <b>{formatINR(inv.balanceDue)}</b></p>
      <label className="block text-sm">Amount received (₹)<input inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value)} className={inp} />
        {p > inv.balanceDue && <span className="text-xs text-red-600">Cannot exceed the balance</span>}</label>
      <div className="grid grid-cols-2 gap-3"><label className="block text-sm">Method<select className={inp} value={method} onChange={e => setMethod(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select></label>
        <label className="block text-sm">Date<input type="date" max={todayIST()} value={date} onChange={e => setDate(e.target.value)} className={inp} /></label></div>
      <label className="block text-sm">Reference (optional)<input value={ref} onChange={e => setRef(e.target.value)} className={inp} /></label>
      {m.isError && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded p-2">{msg(m.error)}</p>}
      <div className="grid grid-cols-2 gap-2"><button onClick={onClose} className={btn}>Cancel</button><button disabled={bad || m.isPending} onClick={() => m.mutate()} className={primary}>{m.isPending ? 'Saving…' : 'Confirm'}</button></div></div></Modal>)
}

export default function StudentDetail() {
  const { id = '' } = useParams(); const qc = useQueryClient(); const owner = useMe().data?.role === 'owner'
  const t = todayIST(); const [month, setMonth] = useState(Number(t.slice(5, 7))); const [year, setYear] = useState(Number(t.slice(0, 4)))
  const [day, setDay] = useState<CalDay | null>(null); const [pay, setPay] = useState<null | 'full' | 'part'>(null)
  const [fin, setFin] = useState(false); const [approve, setApprove] = useState(false); const [note, setNote] = useState('')
  const [clr, setClr] = useState<null | 'waive' | 'undo'>(null); const [reason, setReason] = useState('')
  const stu = useQuery({ queryKey: ['student', id], queryFn: () => getStudent(id) })
  const cal = useQuery({ queryKey: ['cal', id, year, month], queryFn: () => getStudentMonth(id, month, year) })
  const bill = useQuery({ queryKey: ['bill', id, year, month], queryFn: () => previewMonth({ month, year, studentId: id }).then(r => r.data[0] ?? null) })
  const inv = bill.data ?? null
  const pays = useQuery({ queryKey: ['pays', inv?.id], enabled: !!inv?.id, queryFn: () => listPayments({ invoiceId: inv!.id, limit: 50 }).then(r => r.data) })
  const refresh = () => { syncAll(qc) }
  const move = (n: number) => { const d = new Date(Date.UTC(year, month - 1 + n, 1)); setMonth(d.getUTCMonth() + 1); setYear(d.getUTCFullYear()) }
  const gm = useMutation({ mutationFn: () => generate(month, year, [id]), onSuccess: refresh })
  const fm = useMutation({ mutationFn: () => finalize(inv!.id!, { approveUnmarked: approve || undefined, exceptionNote: approve ? note : undefined }), onSuccess: () => { setFin(false); setApprove(false); setNote(''); refresh() } })
  const cm = useMutation({ mutationFn: (b: { cleared: boolean; waive?: boolean; reason?: string }) => setClearance(inv!.id!, b), onSuccess: () => { setClr(null); setReason(''); refresh() } })
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay()); const days = cal.data?.days ?? []
  const payLabel = !inv ? '' : inv.status === 'paid' ? 'PAID' : inv.status === 'partially_paid' ? 'PARTIALLY PAID' : inv.amountPaid > 0 ? 'PARTIALLY PAID' : 'NOT PAID'
  const finalized = !!inv?.id && inv.status !== 'draft'; const err = cm.error ?? gm.error
  const onCheck = () => { if (!inv?.id || !finalized) return; if (inv.duesCleared) setClr('undo'); else if (inv.balanceDue > 0) setClr('waive'); else cm.mutate({ cleared: true }) }
  return (
    <div className="p-3 sm:p-4 space-y-4 max-w-5xl mx-auto pb-24"><NeedsBackend />
      <Link to="/students" className="text-sm text-blue-700">← Students</Link>
      <section className="rounded-lg border bg-white p-4">{stu.data ? <div className="flex items-center gap-3"><div className="h-14 w-14 rounded-full bg-blue-100 text-blue-800 grid place-items-center text-xl font-bold shrink-0">{stu.data.name.split(' ').map(w => w[0]).slice(0, 2).join('')}</div><div><h1 className="text-xl font-semibold">{stu.data.name}</h1>
        <p className="text-sm text-slate-600">Room {stu.data.roomNumber} · {stu.data.academicYear} · {stu.data.studentCode} · <span className={stu.data.status === 'active' ? 'text-emerald-700' : 'text-slate-500'}>{stu.data.status}</span></p></div></div>
        : <div className="h-12 bg-slate-100 rounded animate-pulse" />}</section>
      <div className="lg:grid lg:grid-cols-2 lg:gap-4 lg:items-start space-y-4 lg:space-y-0"><div className="space-y-4">
      <section className="flex items-center justify-between gap-2">
        <button aria-label="Previous month" onClick={() => move(-1)} className="h-12 w-12 grid place-items-center rounded-lg border bg-white"><ChevronLeft /></button>
        <div className="flex gap-2"><select aria-label="Month" value={month} onChange={e => setMonth(Number(e.target.value))} className="h-12 rounded-lg border px-2 text-base bg-white">{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
          <select aria-label="Year" value={year} onChange={e => setYear(Number(e.target.value))} className="h-12 rounded-lg border px-2 text-base bg-white">{[Number(t.slice(0, 4)) - 2, Number(t.slice(0, 4)) - 1, Number(t.slice(0, 4)), Number(t.slice(0, 4)) + 1].map(y => <option key={y}>{y}</option>)}</select></div>
        <button aria-label="Next month" onClick={() => move(1)} className="h-12 w-12 grid place-items-center rounded-lg border bg-white"><ChevronRight /></button></section>
      <section className="rounded-lg border bg-white p-2 sm:p-3">
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-slate-500 mb-1">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w, i) => <div key={i}>{w}</div>)}</div>
        {cal.isLoading ? <div className="h-64 bg-slate-100 rounded animate-pulse" /> : cal.isError ? <p role="alert" className="text-sm text-red-700 p-2">{msg(cal.error)} <button className="underline" onClick={() => cal.refetch()}>Retry</button></p> :
          <div className="grid grid-cols-7 gap-1">{Array.from({ length: lead }, (_, i) => <div key={`b${i}`} />)}{days.map(d => (
            d.applicable ? <button key={d.date} onClick={() => setDay(d)} aria-label={`${d.date}: ${d.dailyStatus?.replace('_', ' ')}`} className={`h-14 rounded-lg border text-sm flex flex-col items-center justify-center ${CELL[d.dailyStatus ?? 'not_recorded']}`}>
              <span className="font-medium">{Number(d.date.slice(8))}</span><span className="text-xs leading-none">{MARK[d.dailyStatus ?? 'not_recorded']}</span></button>
              : <div key={d.date} className="h-14 rounded-lg bg-slate-100 text-slate-400 text-xs flex flex-col items-center justify-center"><span>{Number(d.date.slice(8))}</span><span>N/A</span></div>))}</div>}
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs mt-3"><span>✓ Attended</span><span>✗ Absent</span><span>! Part-marked</span><span>OFF Mess off</span><span>– Unmarked</span><span>N/A Outside membership</span></div>
        {cal.data && (cal.data.totals.incompleteDays > 0 ? <p className="mt-2 text-sm rounded bg-amber-50 text-amber-900 p-2">ATTENDANCE INCOMPLETE: {cal.data.totals.incompleteDays} day(s) up to today are not marked yet.</p> : <p className="mt-2 text-sm rounded bg-emerald-50 text-emerald-900 p-2">All days up to today are marked.</p>)}
      </section>
      </div><div className="space-y-4">
      <section className="rounded-lg border bg-white p-4 space-y-2"><h2 className="font-semibold">Monthly bill – {MONTHS[month - 1]} {year}</h2>
        {bill.isLoading && <div className="h-28 bg-slate-100 rounded animate-pulse" />}{bill.isError && <p role="alert" className="text-sm text-red-700">{msg(bill.error)}</p>}
        {inv && <><div className="text-sm text-slate-600">Period {inv.periodStart} to {inv.periodEnd} · {inv.eligibleDays} eligible days{inv.unmarkedDays > 0 && <span className="text-amber-800"> · {inv.unmarkedDays} unmarked</span>}</div>
          <table className="w-full text-sm"><tbody><tr><td>Eaten {inv.attendedDays} × {formatINR(inv.dailyRateSnapshot)}</td><td className="text-right">{formatINR(inv.mealCharge)}</td></tr>
            <tr><td>Not eaten {inv.missedDays} × {formatINR(inv.missedDayRateSnapshot)}</td><td className="text-right">{formatINR(inv.serviceCharge)}</td></tr>
            {(inv.offDays ?? 0) > 0 && <tr><td>Mess off {inv.offDays} × {formatINR(0)}</td><td className="text-right">{formatINR(0)}</td></tr>}
            {inv.extraFoodCharge !== 0 && <tr><td>Extra food</td><td className="text-right">{formatINR(inv.extraFoodCharge)}</td></tr>}
            {inv.adjustments !== 0 && <tr><td>Adjustments</td><td className="text-right">{formatINR(inv.adjustments)}</td></tr>}
            <tr className="border-t font-semibold text-base"><td className="pt-1">Total bill</td><td className="text-right pt-1">{formatINR(inv.totalAmount)}</td></tr></tbody></table>
          {!inv.id && <button disabled={gm.isPending} onClick={() => gm.mutate()} className={`${primary} w-full`}>{gm.isPending ? 'Generating…' : 'Generate this month’s bill'}</button>}
          {inv.id && inv.status === 'draft' && owner && <button onClick={() => setFin(true)} className={`${primary} w-full`}>Finalize bill</button>}
          {inv.id && inv.status === 'draft' && <p className="text-xs text-slate-500">Draft: it can change until finalized. Payments open after finalizing.</p>}</>}
      </section>
      {inv && finalized && <section className="rounded-lg border bg-white p-4 space-y-3"><h2 className="font-semibold">Payment</h2>
        <div className="grid grid-cols-3 gap-2 text-center text-sm"><div><div className="text-slate-500">Bill</div><b>{formatINR(inv.totalAmount)}</b></div><div><div className="text-slate-500">Paid</div><b>{formatINR(inv.amountPaid)}</b></div><div><div className="text-slate-500">Remaining</div><b>{formatINR(inv.balanceDue)}</b></div></div>
        <div className={`rounded-lg p-2 text-center font-semibold ${payLabel === 'PAID' ? 'bg-emerald-100 text-emerald-900' : payLabel === 'NOT PAID' ? 'bg-red-100 text-red-900' : 'bg-amber-100 text-amber-900'}`}>{payLabel}</div>
        {inv.balanceDue > 0 && <div className="grid grid-cols-2 gap-2"><button onClick={() => setPay('full')} className={primary}>Mark as paid</button><button onClick={() => setPay('part')} className={btn}>Partially paid</button></div>}
        {(pays.data?.length ?? 0) > 0 && <ul className="text-sm divide-y">{pays.data!.map(p => <li key={p.id} className={`py-2 flex justify-between ${p.status === 'reversed' ? 'line-through opacity-60' : ''}`}><span>{p.paymentDate} · {p.method.replace('_', ' ')}{p.reference ? ` · ${p.reference}` : ''}</span><b>{formatINR(p.amount)}</b></li>)}</ul>}
        <label className="flex items-center gap-3 h-12 border-t pt-3"><input type="checkbox" className="h-6 w-6" checked={!!inv.duesCleared} disabled={!owner || cm.isPending} onChange={onCheck} /><span className="font-medium">NO DUES / MONTH CLEARED</span></label>
        {inv.duesCleared ? <div className="rounded-lg bg-emerald-600 text-white p-2 text-center font-semibold">ALL CLEAR{(inv.waivedAmount ?? 0) > 0 ? ` (waived ${formatINR(inv.waivedAmount!)})` : ''}</div> : <div className="rounded-lg bg-slate-100 p-2 text-center text-sm font-medium">DUE / NOT CLEARED</div>}
        {err && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded p-2">{msg(err)}</p>}
      </section>}
      </div></div>
      {day && <DaySheet id={id} d={day} onClose={() => setDay(null)} onSaved={refresh} />}
      {pay && inv?.id && <PayDialog inv={inv} full={pay === 'full'} onClose={() => setPay(null)} onDone={() => { setPay(null); refresh() }} />}
      {fin && inv && <Modal title="Finalize bill?" onClose={() => setFin(false)}><p className="text-sm mb-2">Total {formatINR(inv.totalAmount)}. Rates are locked once finalized.</p>
        {inv.unmarkedDays > 0 && <div className="space-y-2 mb-2"><p className="text-sm bg-amber-50 text-amber-900 rounded p-2">Blocked: {inv.unmarkedDays} unmarked day(s): {inv.unmarkedDates.join(', ')}. Unmarked days are never charged as absent.</p>
          <label className="flex items-center gap-2 text-sm h-12"><input type="checkbox" className="h-5 w-5" checked={approve} onChange={e => setApprove(e.target.checked)} />Approve exception</label>
          {approve && <input aria-label="Exception note" placeholder="Note (required)" value={note} onChange={e => setNote(e.target.value)} className="w-full h-12 rounded-lg border px-3" />}</div>}
        {fm.isError && <p role="alert" className="text-sm text-red-700 mb-2">{msg(fm.error)}</p>}
        <div className="grid grid-cols-2 gap-2"><button onClick={() => setFin(false)} className={btn}>Cancel</button><button disabled={fm.isPending || (inv.unmarkedDays > 0 && (!approve || note.trim().length < 3))} onClick={() => fm.mutate()} className={primary}>{fm.isPending ? 'Working…' : 'Finalize'}</button></div></Modal>}
      {clr && inv && <Modal title={clr === 'waive' ? `Waive ${formatINR(inv.balanceDue)} and clear?` : 'Remove ALL CLEAR?'} onClose={() => setClr(null)}>
        <p className="text-sm mb-2">{clr === 'waive' ? 'The remaining balance is written off as a waiver (not a payment). The original bill and payments stay unchanged.' : 'This marks the month as due again and restores any waived balance. The change is recorded in the audit history.'}</p>
        <input aria-label="Reason" placeholder={clr === 'waive' ? 'Reason (required)' : 'Reason (optional)'} value={reason} onChange={e => setReason(e.target.value)} className="w-full h-12 rounded-lg border px-3 mb-2" />
        {cm.isError && <p role="alert" className="text-sm text-red-700 mb-2">{msg(cm.error)}</p>}
        <div className="grid grid-cols-2 gap-2"><button onClick={() => setClr(null)} className={btn}>Cancel</button>
          <button disabled={cm.isPending || (clr === 'waive' && reason.trim().length < 3)} onClick={() => cm.mutate(clr === 'waive' ? { cleared: true, waive: true, reason } : { cleared: false, reason: reason || undefined })} className={primary}>{cm.isPending ? 'Saving…' : 'Confirm'}</button></div></Modal>}
    </div>)
}
