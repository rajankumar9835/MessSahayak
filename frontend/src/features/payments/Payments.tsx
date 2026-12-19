import { useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { createPayment, listPayments, reversePayment } from '../../api/payments.api'
import { listInvoices } from '../../api/billing.api'
import { listStudents } from '../../api/students.api'
import { ApiError, USE_MOCK } from '../../api/client'
import type { Payment } from '../../api/types'
import { useMe } from '../../hooks/useAuth'
import { useDebounced } from '../../lib/debounce'
import { todayIST } from '../../lib/dates'
import { formatINR, rupeesToPaise } from '../../lib/money'
import { syncAll } from '../../lib/sync'
import Modal from '../../components/Modal'
import NeedsBackend from '../../components/NeedsBackend'

const uuid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`)
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')

function RecordPayment({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient(); const key = useRef(uuid()).current
  const [s, setS] = useState(''); const ds = useDebounced(s, 250); const [stu, setStu] = useState<{ id: string; name: string; room: string } | null>(null)
  const [inv, setInv] = useState(''); const [amt, setAmt] = useState(''); const [method, setMethod] = useState('cash'); const [ref, setRef] = useState(''); const [date, setDate] = useState(todayIST()); const [notes, setNotes] = useState('')
  const [after, setAfter] = useState<number | null>(null); const [fe, setFe] = useState<Record<string, string>>({})
  const sq = useQuery({ queryKey: ['pay-stu', ds], enabled: !USE_MOCK && !stu && ds.length > 1, queryFn: () => listStudents({ search: ds, status: 'active', limit: 6 }).then(r => r.data) })
  const iq = useQuery({ queryKey: ['pay-inv', stu?.id], enabled: !!stu, queryFn: () => listInvoices({ studentId: stu!.id, limit: 50 }) })
  const open = (iq.data ?? []).filter(i => i.id && i.status !== 'draft' && i.balanceDue > 0)
  const chosen = open.find(i => i.id === inv)
  const m = useMutation({ mutationFn: () => createPayment({ studentId: stu!.id, invoiceId: inv, amount: rupeesToPaise(amt), method, reference: ref || undefined, paymentDate: date, notes: notes || undefined, idempotencyKey: key }),
    onSuccess: r => { setAfter((r.meta as { invoiceBalanceDue?: number } | undefined)?.invoiceBalanceDue ?? 0); syncAll(qc); qc.invalidateQueries({ queryKey: ['pay-inv'] }) },
    onError: e => e instanceof ApiError && setFe(e.fields ?? {}) })
  const bad = !chosen || !/^\d+(\.\d{1,2})?$/.test(amt) || rupeesToPaise(amt) < 1 || rupeesToPaise(amt) > chosen.balanceDue
  const inp = 'mt-1 w-full h-11 rounded-lg border px-3'
  if (after !== null) return <Modal title="Payment recorded" onClose={onClose}><p className="text-sm mb-3">Remaining balance on this invoice: <b>{formatINR(after)}</b></p><div className="flex justify-end"><button onClick={onClose} className="h-11 rounded-lg bg-blue-600 text-white px-4">Done</button></div></Modal>
  return (
    <Modal title="Record payment" onClose={onClose}><div className="space-y-3">
      {!stu ? <div><label className="block text-sm">Student<input autoFocus value={s} onChange={e => setS(e.target.value)} placeholder="Type name or room" className={inp} /></label>
        <ul className="mt-1">{sq.data?.map(x => <li key={x.id}><button onClick={() => setStu({ id: x.id, name: x.name, room: x.roomNumber })} className="w-full text-left h-11 px-3 rounded hover:bg-slate-50">{x.name} · Room {x.roomNumber}</button></li>)}</ul></div>
        : <div className="text-sm flex items-center justify-between"><span><b>{stu.name}</b> · Room {stu.room}</span><button className="underline" onClick={() => { setStu(null); setInv('') }}>Change</button></div>}
      {stu && <label className="block text-sm">Invoice<select className={inp} value={inv} onChange={e => setInv(e.target.value)}><option value="">{iq.isLoading ? 'Loading…' : open.length ? 'Select invoice' : 'No invoices with balance due'}</option>
        {open.map(i => <option key={i.id!} value={i.id!}>{i.invoiceNumber} – due {formatINR(i.balanceDue)}</option>)}</select></label>}
      <div className="grid grid-cols-2 gap-3"><label className="block text-sm">Amount (₹)<input inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value)} className={inp} />
        {chosen && rupeesToPaise(amt) > chosen.balanceDue && <span className="text-xs text-red-600">Exceeds balance {formatINR(chosen.balanceDue)}</span>}{fe.amount && <span className="text-xs text-red-600">{fe.amount}</span>}</label>
        <label className="block text-sm">Method<select className={inp} value={method} onChange={e => setMethod(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select></label></div>
      <div className="grid grid-cols-2 gap-3"><label className="block text-sm">Reference<input value={ref} onChange={e => setRef(e.target.value)} className={inp} /></label>
        <label className="block text-sm">Date<input type="date" max={todayIST()} value={date} onChange={e => setDate(e.target.value)} className={inp} />{fe.paymentDate && <span className="text-xs text-red-600">{fe.paymentDate}</span>}</label></div>
      <label className="block text-sm">Notes<input value={notes} onChange={e => setNotes(e.target.value)} className={inp} /></label>
      {m.isError && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded p-2">{msg(m.error)}</p>}
      <div className="flex justify-end gap-2"><button onClick={onClose} className="h-11 rounded-lg border px-4">Cancel</button>
        <button disabled={bad || m.isPending} onClick={() => m.mutate()} className="h-11 rounded-lg bg-blue-600 text-white px-4 disabled:opacity-50">{m.isPending ? 'Saving…' : 'Record payment'}</button></div></div></Modal>)
}

export default function Payments() {
  const qc = useQueryClient(); const owner = useMe().data?.role === 'owner'
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [page, setPage] = useState(1)
  const [rec, setRec] = useState(false); const [rev, setRev] = useState<Payment | null>(null); const [reason, setReason] = useState('')
  const q = useQuery({ queryKey: ['payments', from, to, page], enabled: !USE_MOCK, placeholderData: keepPreviousData, queryFn: () => listPayments({ from, to, page, limit: 25 }) })
  const rm = useMutation({ mutationFn: (p: Payment) => reversePayment(p.id, reason), onSuccess: () => { setRev(null); setReason(''); syncAll(qc) } })
  const rows = q.data?.data ?? []
  return (
    <div className="p-4 space-y-3 max-w-5xl"><NeedsBackend />
      <div className="flex items-center justify-between"><h1 className="text-xl font-semibold">Payments</h1><button onClick={() => setRec(true)} className="h-11 rounded-lg bg-blue-600 text-white px-4 flex items-center gap-1"><Plus size={18} />Record payment</button></div>
      <div className="flex flex-wrap gap-2 items-center text-sm"><label>From <input type="date" value={from} onChange={e => { setFrom(e.target.value); setPage(1) }} className="h-11 rounded-lg border px-2 text-base" /></label>
        <label>To <input type="date" value={to} onChange={e => { setTo(e.target.value); setPage(1) }} className="h-11 rounded-lg border px-2 text-base" /></label></div>
      {q.isError && <div role="alert" className="rounded-lg bg-red-50 text-red-700 p-3">{msg(q.error)} <button className="underline" onClick={() => q.refetch()}>Retry</button></div>}
      {!q.isLoading && !USE_MOCK && rows.length === 0 && <p className="text-center text-slate-500 py-10">No payments found.</p>}
      <div className="space-y-2">{rows.map(p => (
        <div key={p.id} className={`rounded-lg border bg-white p-3 flex flex-wrap items-center gap-2 ${p.status === 'reversed' ? 'opacity-60' : ''}`}>
          <div className="flex-1 min-w-[200px]"><div className="font-medium">{p.studentName} <span className="text-sm text-slate-500">Room {p.roomNumber}</span></div>
            <div className="text-sm text-slate-500">{p.invoiceNumber} · {p.paymentDate} · {p.method.replace('_', ' ')}{p.reference ? ` · ${p.reference}` : ''}</div></div>
          <div className="font-semibold">{formatINR(p.amount)}</div>
          {p.status === 'reversed' ? <span className="text-xs rounded bg-red-100 text-red-800 px-1.5 py-0.5">Reversed</span>
            : owner && <button onClick={() => setRev(p)} className="h-11 rounded-lg border px-3 text-sm">Reverse</button>}</div>))}</div>
      {q.data?.meta && <div className="flex items-center justify-between text-sm"><span>Page {q.data.meta.page} of {q.data.meta.totalPages}</span>
        <div className="flex gap-2"><button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="h-11 rounded-lg border px-4 disabled:opacity-40">Previous</button><button disabled={page >= q.data.meta.totalPages} onClick={() => setPage(p => p + 1)} className="h-11 rounded-lg border px-4 disabled:opacity-40">Next</button></div></div>}
      {rec && <RecordPayment onClose={() => setRec(false)} />}
      {rev && <Modal title={`Reverse ${formatINR(rev.amount)} from ${rev.studentName}?`} onClose={() => setRev(null)}><p className="text-sm mb-2">The amount is added back to the invoice balance. This cannot be undone.</p>
        <input aria-label="Reason" placeholder="Reason (required)" value={reason} onChange={e => setReason(e.target.value)} className="w-full h-11 rounded-lg border px-3 mb-2" />
        {rm.isError && <p role="alert" className="text-sm text-red-700 mb-2">{msg(rm.error)}</p>}
        <div className="flex justify-end gap-2"><button onClick={() => setRev(null)} className="h-11 rounded-lg border px-4">Cancel</button>
          <button disabled={reason.trim().length < 3 || rm.isPending} onClick={() => rm.mutate(rev)} className="h-11 rounded-lg bg-red-600 text-white px-4 disabled:opacity-50">{rm.isPending ? 'Working…' : 'Reverse payment'}</button></div></Modal>}
    </div>)
}
