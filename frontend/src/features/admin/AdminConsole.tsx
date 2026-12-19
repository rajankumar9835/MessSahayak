import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Copy, KeyRound, LogOut, Plus, ShieldCheck } from 'lucide-react'
import { createMess, listMesses, resetOwnerPassword, updateMess, type MessRow } from '../../api/admin.api'
import { logout } from '../../api/auth.api'
import { ApiError } from '../../api/client'
import Modal from '../../components/Modal'

const CH = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const genPw = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => CH[b % CH.length]).join('')
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
const base = z.object({ messName: z.string().trim().min(2, 'Enter the mess name'), ownerName: z.string().trim().min(2, 'Enter the owner name'),
  mobile: z.string().trim().regex(/^\d{10}$/, 'Enter a 10 digit mobile number'), email: z.string().trim().email('Enter a valid email') })
const createSchema = base.extend({ password: z.string().min(8, 'At least 8 characters') })
type V = z.infer<typeof createSchema>
const inp = 'mt-1 w-full h-12 rounded-xl border px-3 text-base'

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return <label className="block text-sm font-medium">{label}{children}{error && <span className="block text-xs text-red-600 font-normal">{error}</span>}</label>
}

function PwInput({ reg, error, onGen }: { reg: object; error?: string; onGen: () => void }) {
  return <Field label="Password" error={error}><div className="flex gap-2"><input className={inp} autoComplete="new-password" {...reg} />
    <button type="button" onClick={onGen} className="mt-1 h-12 rounded-xl border px-3 text-sm shrink-0">Generate</button></div></Field>
}

function Creds({ text, onClose }: { text: string; onClose: () => void }) {
  return <Modal title="Share these with the owner" onClose={onClose}><pre className="whitespace-pre-wrap text-sm bg-slate-50 rounded-xl p-3">{text}</pre>
    <p className="text-xs text-slate-500 mt-2">The password is not shown again. Owners cannot change it themselves.</p>
    <div className="grid grid-cols-2 gap-2 mt-3"><button className="h-12 rounded-xl border flex items-center justify-center gap-2" onClick={() => navigator.clipboard?.writeText(text)}><Copy size={16} />Copy</button>
      <button className="h-12 rounded-xl bg-blue-600 text-white" onClick={onClose}>Done</button></div></Modal>
}

function MessForm({ row, onDone }: { row: MessRow | null; onDone: (creds?: string) => void }) {
  const qc = useQueryClient()
  const f = useForm<V>({ resolver: zodResolver(row ? (base as unknown as typeof createSchema) : createSchema),
    defaultValues: row ? { messName: row.messName, ownerName: row.owner?.name ?? '', mobile: row.owner?.mobile ?? '', email: row.owner?.email ?? '' } : { password: genPw() } })
  const m = useMutation({ mutationFn: (v: V) => (row ? updateMess(row.id, { messName: v.messName, ownerName: v.ownerName, mobile: v.mobile, email: v.email }) : createMess(v)),
    onSuccess: (_r, v) => { qc.invalidateQueries({ queryKey: ['admin'] }); onDone(row ? undefined : `Mess: ${v.messName}\nLogin: ${v.mobile} (or ${v.email})\nPassword: ${v.password}`) },
    onError: e => { if (e instanceof ApiError) Object.entries(e.fields ?? {}).forEach(([k, t]) => f.setError(k as keyof V, { message: t })); f.setError('root', { message: msg(e) }) } })
  const er = f.formState.errors
  return (
    <form onSubmit={f.handleSubmit(v => m.mutate(v))} className="space-y-3" noValidate>
      {er.root && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-xl p-2">{er.root.message}</p>}
      <Field label="Mess name" error={er.messName?.message}><input className={inp} {...f.register('messName')} /></Field>
      <Field label="Owner name" error={er.ownerName?.message}><input className={inp} {...f.register('ownerName')} /></Field>
      <Field label="Mobile number" error={er.mobile?.message}><input className={inp} inputMode="numeric" maxLength={10} {...f.register('mobile')} /></Field>
      <Field label="Email" error={er.email?.message}><input className={inp} type="email" autoCapitalize="none" {...f.register('email')} /></Field>
      {!row && <PwInput reg={f.register('password')} error={er.password?.message} onGen={() => f.setValue('password', genPw())} />}
      <div className="grid grid-cols-2 gap-2 pt-1"><button type="button" onClick={() => onDone()} className="h-12 rounded-xl border">Cancel</button>
        <button disabled={m.isPending} className="h-12 rounded-xl bg-blue-600 text-white disabled:opacity-60">{m.isPending ? 'Saving…' : row ? 'Save changes' : 'Create owner'}</button></div>
    </form>)
}

function ResetForm({ row, onDone }: { row: MessRow; onDone: (creds?: string) => void }) {
  const [pw, setPw] = useState(genPw())
  const m = useMutation({ mutationFn: () => resetOwnerPassword(row.id, pw), onSuccess: () => onDone(`Mess: ${row.messName}\nLogin: ${row.owner?.mobile ?? row.owner?.email}\nNew password: ${pw}`) })
  return <div className="space-y-3"><p className="text-sm">Set a new password for <b>{row.owner?.name}</b>. They will be signed out everywhere.</p>
    <div className="flex gap-2"><input className={inp} value={pw} onChange={e => setPw(e.target.value)} /><button type="button" onClick={() => setPw(genPw())} className="mt-1 h-12 rounded-xl border px-3 text-sm shrink-0">Generate</button></div>
    {pw.length < 8 && <p className="text-xs text-red-600">At least 8 characters</p>}{m.isError && <p role="alert" className="text-sm text-red-700">{msg(m.error)}</p>}
    <div className="grid grid-cols-2 gap-2"><button onClick={() => onDone()} className="h-12 rounded-xl border">Cancel</button>
      <button disabled={pw.length < 8 || m.isPending} onClick={() => m.mutate()} className="h-12 rounded-xl bg-blue-600 text-white disabled:opacity-50">{m.isPending ? 'Saving…' : 'Set password'}</button></div></div>
}

export default function AdminConsole() {
  const qc = useQueryClient(); const nav = useNavigate()
  const q = useQuery({ queryKey: ['admin', 'messes'], queryFn: listMesses })
  const [dlg, setDlg] = useState<null | { kind: 'new' } | { kind: 'edit' | 'reset' | 'toggle'; row: MessRow }>(null); const [creds, setCreds] = useState('')
  const tg = useMutation({ mutationFn: (r: MessRow) => updateMess(r.id, { isActive: !r.isActive }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin'] }); setDlg(null) } })
  const done = (c?: string) => { setDlg(null); if (c) setCreds(c) }
  const out = async () => { await logout(); qc.clear(); nav('/login') }
  return (
    <div className="min-h-dvh bg-[#f4f6fb]">
      <header className="bg-[#0b1437] text-white px-4 h-14 flex items-center justify-between"><div className="flex items-center gap-2 font-bold"><ShieldCheck className="text-amber-400" />MessMate Admin</div>
        <button onClick={out} className="h-10 rounded-lg border border-white/30 px-3 text-sm flex items-center gap-1"><LogOut size={16} />Logout</button></header>
      <main className="p-4 max-w-3xl mx-auto space-y-3">
        <div className="flex items-center justify-between"><h1 className="text-xl font-semibold">Mess owners</h1>
          <button onClick={() => setDlg({ kind: 'new' })} className="h-12 rounded-xl bg-blue-600 text-white px-4 flex items-center gap-1"><Plus size={18} />Add owner</button></div>
        {q.isError && <p role="alert" className="rounded-xl bg-red-50 text-red-700 p-3">{msg(q.error)}</p>}
        {q.isLoading && <div className="h-24 rounded-xl bg-slate-100 animate-pulse" />}
        {q.data?.length === 0 && <p className="text-center text-slate-500 py-10">No messes yet. Add the first owner.</p>}
        {q.data?.map(r => (
          <div key={r.id} className="rounded-2xl border bg-white p-4 space-y-2">
            <div className="flex items-center justify-between gap-2"><div className="font-semibold text-lg">{r.messName}</div>
              <span className={`text-xs rounded-full px-2 py-1 ${r.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>{r.isActive ? 'Active' : 'Disabled'}</span></div>
            <div className="text-sm text-slate-600">{r.owner?.name} · {r.owner?.mobile}<br />{r.owner?.email}</div>
            <div className="grid grid-cols-3 gap-2 pt-1">
              <button onClick={() => setDlg({ kind: 'edit', row: r })} className="h-11 rounded-xl border text-sm">Edit</button>
              <button onClick={() => setDlg({ kind: 'reset', row: r })} className="h-11 rounded-xl border text-sm flex items-center justify-center gap-1"><KeyRound size={14} />Password</button>
              <button onClick={() => setDlg({ kind: 'toggle', row: r })} className="h-11 rounded-xl border text-sm">{r.isActive ? 'Disable' : 'Enable'}</button></div>
          </div>))}
      </main>
      {dlg?.kind === 'new' && <Modal title="New mess owner" onClose={() => setDlg(null)}><MessForm row={null} onDone={done} /></Modal>}
      {dlg?.kind === 'edit' && <Modal title="Edit owner" onClose={() => setDlg(null)}><MessForm row={dlg.row} onDone={done} /></Modal>}
      {dlg?.kind === 'reset' && <Modal title="Reset password" onClose={() => setDlg(null)}><ResetForm row={dlg.row} onDone={done} /></Modal>}
      {dlg?.kind === 'toggle' && <Modal title={`${dlg.row.isActive ? 'Disable' : 'Enable'} ${dlg.row.messName}?`} onClose={() => setDlg(null)}>
        <p className="text-sm mb-3">{dlg.row.isActive ? 'The owner is signed out and cannot log in. Their data is kept.' : 'The owner can log in again.'}</p>
        {tg.isError && <p role="alert" className="text-sm text-red-700 mb-2">{msg(tg.error)}</p>}
        <div className="grid grid-cols-2 gap-2"><button onClick={() => setDlg(null)} className="h-12 rounded-xl border">Cancel</button>
          <button disabled={tg.isPending} onClick={() => tg.mutate(dlg.row)} className="h-12 rounded-xl bg-blue-600 text-white disabled:opacity-60">{tg.isPending ? 'Working…' : 'Confirm'}</button></div></Modal>}
      {creds && <Creds text={creds} onClose={() => setCreds('')} />}
    </div>)
}
