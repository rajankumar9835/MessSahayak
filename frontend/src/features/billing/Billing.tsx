import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Printer } from 'lucide-react'
import { addAdjustment, finalize, generate, previewMonth } from '../../api/billing.api'
import { USE_MOCK } from '../../api/client'
import type { Invoice } from '../../api/types'
import { useMe } from '../../hooks/useAuth'
import { useDebounced } from '../../lib/debounce'
import { todayIST } from '../../lib/dates'
import { formatINR, rupeesToPaise } from '../../lib/money'
import { syncAll } from '../../lib/sync'
import Modal from '../../components/Modal'
import NeedsBackend from '../../components/NeedsBackend'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
const badge: Record<string, string> = { draft: 'bg-slate-200', finalized: 'bg-blue-100 text-blue-800', partially_paid: 'bg-amber-100 text-amber-800', paid: 'bg-emerald-100 text-emerald-800', overdue: 'bg-red-100 text-red-800' }

function Detail({ r, onClose }: { r: Invoice; onClose: () => void }) {
  return (
    <Modal title={`${r.studentName} – ${MONTHS[r.billingMonth - 1]} ${r.billingYear}`} onClose={onClose}>
      <div className="print-area space-y-3 text-sm">
        <div><b>{r.invoiceNumber ?? 'Preview (not saved)'}</b> · Room {r.roomNumber} · {r.academicYear}<br />Period {r.periodStart} to {r.periodEnd} ({r.eligibleDays} eligible days)</div>
        <div className="rounded bg-slate-50 p-2">Attended {r.attendedDays} × {formatINR(r.dailyRateSnapshot)} = {formatINR(r.mealCharge)}<br />
          Missed {r.missedDays} × {formatINR(r.missedDayRateSnapshot)} = {formatINR(r.serviceCharge)}</div>
        {r.unmarkedDays > 0 && <div className="rounded bg-amber-50 text-amber-900 p-2 flex gap-2"><AlertTriangle size={16} className="shrink-0 mt-0.5" /><span>{r.unmarkedDays} unmarked day(s): {r.unmarkedDates.join(', ')}</span></div>}
        <table className="w-full"><tbody>{r.lineItems.map((l, i) => <tr key={i} className="border-t"><td className="py-1">{l.description}</td><td className="text-right">{l.quantity} × {formatINR(l.unitAmount)}</td><td className="text-right w-24">{formatINR(l.amount)}</td></tr>)}
          <tr className="border-t font-semibold"><td className="py-1" colSpan={2}>Total</td><td className="text-right">{formatINR(r.totalAmount)}</td></tr>
          <tr><td colSpan={2}>Paid</td><td className="text-right">{formatINR(r.amountPaid)}</td></tr>
          <tr className="font-semibold"><td colSpan={2}>Balance due</td><td className="text-right">{formatINR(r.balanceDue)}</td></tr></tbody></table>
      </div>
      <div className="no-print flex justify-end gap-2 mt-3"><button onClick={() => window.print()} className="h-11 rounded-lg border px-4 flex items-center gap-1"><Printer size={16} />Print</button>
        <button onClick={onClose} className="h-11 rounded-lg border px-4">Close</button></div>
    </Modal>)
}

export default function Billing() {
  const qc = useQueryClient(); const owner = useMe().data?.role === 'owner'
  const t = todayIST(); const [month, setMonth] = useState(Number(t.slice(5, 7))); const [year, setYear] = useState(Number(t.slice(0, 4)))
  const [input, setInput] = useState(''); const search = useDebounced(input, 250); const [page, setPage] = useState(1)
  const [view, setView] = useState<Invoice | null>(null); const [fin, setFin] = useState<Invoice | null>(null); const [adj, setAdj] = useState<Invoice | null>(null); const [gen, setGen] = useState(false)
  const [approve, setApprove] = useState(false); const [text, setText] = useState(''); const [amt, setAmt] = useState(''); const [notice, setNotice] = useState('')
  const q = useQuery({ queryKey: ['preview', month, year, search, page], enabled: !USE_MOCK, placeholderData: keepPreviousData,
    queryFn: () => previewMonth({ month, year, search, page, limit: 50 }) })
  const done = (m: string) => { setNotice(m); setFin(null); setAdj(null); setGen(false); setApprove(false); setText(''); setAmt(''); syncAll(qc) }
  const gm = useMutation({ mutationFn: () => generate(month, year), onSuccess: r => done(`Invoices generated: ${Object.entries(r).map(([k, v]) => `${k} ${v}`).join(', ')}`) })
  const fm = useMutation({ mutationFn: (r: Invoice) => finalize(r.id!, { approveUnmarked: approve || undefined, exceptionNote: approve ? text : undefined }), onSuccess: () => done('Invoice finalized.') })
  const am = useMutation({ mutationFn: (r: Invoice) => addAdjustment(r.id!, { amount: rupeesToPaise(amt), reason: text }), onSuccess: () => done('Adjustment added.') })
  const rows = q.data?.data ?? []; const meta = q.data?.meta as (typeof q.data extends { meta?: infer M } ? M : never) & { totals?: { totalAmount: number; unmarkedStudents: number } }
  const sel = 'h-11 rounded-lg border px-2 text-base'; const bt = 'h-11 rounded-lg border px-3 text-sm'
  const needText = fin && approve && text.trim().length < 3
  return (
    <div className="p-4 space-y-3 max-w-6xl"><NeedsBackend />
      <h1 className="text-xl font-semibold">Monthly Billing</h1>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Month" className={sel} value={month} onChange={e => { setMonth(Number(e.target.value)); setPage(1) }}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
        <select aria-label="Year" className={sel} value={year} onChange={e => { setYear(Number(e.target.value)); setPage(1) }}>{[Number(t.slice(0, 4)) - 1, Number(t.slice(0, 4))].map(y => <option key={y}>{y}</option>)}</select>
        <input aria-label="Search" placeholder="Search student or room" value={input} onChange={e => { setInput(e.target.value); setPage(1) }} className="h-11 rounded-lg border px-3 flex-1 min-w-[180px]" />
        {owner && <button onClick={() => setGen(true)} className="h-11 rounded-lg bg-blue-600 text-white px-4">Generate invoices</button>}
      </div>
      {notice && <p role="status" className="rounded-lg bg-emerald-50 text-emerald-800 p-2 text-sm">{notice}</p>}
      {q.isError && <div role="alert" className="rounded-lg bg-red-50 text-red-700 p-3">{msg(q.error)} <button className="underline" onClick={() => q.refetch()}>Retry</button></div>}
      {meta?.totals && <p className="text-sm text-slate-600">Month total {formatINR(meta.totals.totalAmount)} · {meta.totals.unmarkedStudents} student(s) with unmarked days</p>}
      {q.isLoading && !USE_MOCK && Array.from({ length: 5 }, (_, i) => <div key={i} className="h-20 rounded-lg bg-slate-100 animate-pulse" />)}
      <div className="space-y-2">{rows.map(r => (
        <div key={r.studentId} className="rounded-lg border bg-white p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{r.studentName}</span><span className="text-sm text-slate-500">Room {r.roomNumber}</span>
            <span className={`text-xs rounded px-1.5 py-0.5 ${badge[r.status]}`}>{r.status.replace('_', ' ')}</span>
            {r.unmarkedDays > 0 && <span className="text-xs rounded px-1.5 py-0.5 bg-amber-100 text-amber-900 flex items-center gap-1"><AlertTriangle size={12} />{r.unmarkedDays} unmarked</span>}
            <span className="ml-auto font-semibold">{formatINR(r.totalAmount)}</span></div>
          <div className="text-sm text-slate-600">Attended {r.attendedDays} · Missed {r.missedDays} · Meals {formatINR(r.mealCharge)} · Service {formatINR(r.serviceCharge)} · Extra {formatINR(r.extraFoodCharge)} · Adj {formatINR(r.adjustments)} · Due {formatINR(r.balanceDue)}</div>
          <div className="flex flex-wrap gap-2"><button className={bt} onClick={() => setView(r)}>Details / Print</button>
            {owner && r.id && r.status === 'draft' && <button className={bt} onClick={() => setFin(r)}>Finalize</button>}
            {owner && r.id && <button className={bt} onClick={() => setAdj(r)}>Add adjustment</button>}
            {!r.id && <span className="text-xs text-slate-500 self-center">Not generated yet</span>}</div>
        </div>))}</div>
      {!q.isLoading && !USE_MOCK && rows.length === 0 && <p className="text-center text-slate-500 py-10">No students for this month.</p>}
      {q.data?.meta && <div className="flex items-center justify-between text-sm"><span>Page {q.data.meta.page} of {q.data.meta.totalPages}</span>
        <div className="flex gap-2"><button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className={`${bt} disabled:opacity-40`}>Previous</button><button disabled={page >= q.data.meta.totalPages} onClick={() => setPage(p => p + 1)} className={`${bt} disabled:opacity-40`}>Next</button></div></div>}
      {view && <Detail r={view} onClose={() => setView(null)} />}
      {gen && <Modal title="Generate invoices?" onClose={() => setGen(false)}><p className="text-sm mb-3">Creates or refreshes draft invoices for {MONTHS[month - 1]} {year}. Finalized invoices are not changed.</p>
        {gm.isError && <p role="alert" className="text-sm text-red-700 mb-2">{msg(gm.error)}</p>}
        <div className="flex justify-end gap-2"><button className={bt} onClick={() => setGen(false)}>Cancel</button><button disabled={gm.isPending} onClick={() => gm.mutate()} className="h-11 rounded-lg bg-blue-600 text-white px-4 disabled:opacity-60">{gm.isPending ? 'Generating…' : 'Generate'}</button></div></Modal>}
      {fin && <Modal title={`Finalize ${fin.studentName}?`} onClose={() => setFin(null)}><p className="text-sm mb-2">Total {formatINR(fin.totalAmount)}. Finalized invoices lock their rates and can no longer be regenerated.</p>
        {fin.unmarkedDays > 0 && <div className="space-y-2 mb-2"><p className="text-sm bg-amber-50 text-amber-900 rounded p-2">Blocked: {fin.unmarkedDays} unmarked day(s): {fin.unmarkedDates.join(', ')}. Fix attendance, or approve as an exception.</p>
          <label className="flex items-center gap-2 text-sm h-11"><input type="checkbox" className="h-5 w-5" checked={approve} onChange={e => setApprove(e.target.checked)} />Approve exception</label>
          {approve && <input aria-label="Exception note" placeholder="Exception note (required)" value={text} onChange={e => setText(e.target.value)} className="w-full h-11 rounded-lg border px-3" />}</div>}
        {fm.isError && <p role="alert" className="text-sm text-red-700 mb-2">{msg(fm.error)}</p>}
        <div className="flex justify-end gap-2"><button className={bt} onClick={() => setFin(null)}>Cancel</button>
          <button disabled={fm.isPending || (fin.unmarkedDays > 0 && (!approve || !!needText))} onClick={() => fm.mutate(fin)} className="h-11 rounded-lg bg-blue-600 text-white px-4 disabled:opacity-50">{fm.isPending ? 'Working…' : 'Finalize'}</button></div></Modal>}
      {adj && <Modal title={`Adjustment for ${adj.studentName}`} onClose={() => setAdj(null)}>
        <label className="block text-sm mb-2">Amount in ₹ (negative = discount)<input inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value)} className="mt-1 w-full h-11 rounded-lg border px-3" placeholder="-50" /></label>
        <label className="block text-sm mb-2">Reason<input value={text} onChange={e => setText(e.target.value)} className="mt-1 w-full h-11 rounded-lg border px-3" /></label>
        {am.isError && <p role="alert" className="text-sm text-red-700 mb-2">{msg(am.error)}</p>}
        <div className="flex justify-end gap-2"><button className={bt} onClick={() => setAdj(null)}>Cancel</button>
          <button disabled={am.isPending || !/^-?\d+(\.\d{1,2})?$/.test(amt) || Number(amt) === 0 || text.trim().length < 3} onClick={() => am.mutate(adj)} className="h-11 rounded-lg bg-blue-600 text-white px-4 disabled:opacity-50">{am.isPending ? 'Saving…' : 'Add'}</button></div></Modal>}
    </div>)
}
