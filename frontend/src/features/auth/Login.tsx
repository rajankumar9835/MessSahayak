import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { AlertTriangle, Eye, EyeOff, Loader2, ShieldCheck, Store, UtensilsCrossed } from 'lucide-react'
import { login } from '../../api/auth.api'
import { ApiError } from '../../api/client'
import { loginSchema, type LoginInput } from '../../api/types'
import { useMe } from '../../hooks/useAuth'

type Tab = 'owner' | 'admin'
export default function Login() {
  const qc = useQueryClient(); const nav = useNavigate(); const me = useMe()
  const [tab, setTab] = useState<Tab>('owner'); const [show, setShow] = useState(false); const [caps, setCaps] = useState(false)
  const f = useForm<LoginInput>({ resolver: zodResolver(loginSchema) })
  const err = f.formState.errors
  const submit = f.handleSubmit(async v => {
    try { const u = await login({ ...v, as: tab }); qc.setQueryData(['me'], u); nav(u.role === 'admin' ? '/admin' : '/') }
    catch (e) {
      f.setValue('password', '')
      f.setError('root', { message: e instanceof ApiError ? (e.status === 429 ? 'Too many attempts. Please wait a few minutes and try again.' : e.message) : 'Cannot reach the server. Check your connection and try again.' })
    }
  })
  if (me.data) return <Navigate to={me.data.role === 'admin' ? '/admin' : '/'} replace />
  const inp = (bad: boolean) => `mt-1 w-full h-12 rounded-xl border px-3 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 ${bad ? 'border-red-400' : 'border-slate-300'}`
  const pick = (t: Tab) => { setTab(t); f.reset({ identifier: '', password: '' }); f.clearErrors() }
  return (
    <div className="min-h-dvh flex flex-col md:grid md:grid-cols-2 bg-white">
      <div className="bg-gradient-to-br from-[#0b1437] via-[#10205e] to-[#1e3a8a] text-white px-6 pt-10 pb-16 md:flex md:flex-col md:justify-center md:p-12">
        <div className="flex items-center gap-2 text-2xl font-bold"><UtensilsCrossed className="text-amber-400" />MessMate</div>
        <p className="mt-3 text-lg text-slate-100 md:text-3xl md:font-semibold">Smart Mess Management</p>
        <p className="text-slate-300">Simple. Reliable. Efficient.</p>
      </div>
      <div className="flex-1 -mt-8 md:mt-0 rounded-t-3xl md:rounded-none bg-white px-5 pt-6 pb-8 md:grid md:place-items-center">
        <form onSubmit={submit} className="w-full max-w-sm mx-auto space-y-4" noValidate>
          <div role="tablist" aria-label="Login type" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            {([['owner', 'Mess Owner', Store], ['admin', 'Admin', ShieldCheck]] as const).map(([t, label, Icon]) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => pick(t)}
                className={`h-11 rounded-lg flex items-center justify-center gap-2 text-sm font-medium ${tab === t ? 'bg-white shadow text-blue-700' : 'text-slate-600'}`}><Icon size={18} />{label}</button>))}
          </div>
          <div><h1 className="text-2xl font-semibold">{tab === 'owner' ? 'Mess Owner login' : 'Admin login'}</h1>
            <p className="text-sm text-slate-500">{tab === 'owner' ? 'Use the mobile number or email given to you.' : 'Platform administrators only.'}</p></div>
          {err.root && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-xl p-3">{err.root.message}</p>}
          <label className="block text-sm font-medium">Mobile number or email
            <input autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false} aria-invalid={!!err.identifier} className={inp(!!err.identifier)} {...f.register('identifier')} />
            {err.identifier && <span className="text-xs text-red-600 font-normal">{err.identifier.message}</span>}</label>
          <label className="block text-sm font-medium">Password
            <div className="relative"><input type={show ? 'text' : 'password'} autoComplete="current-password" aria-invalid={!!err.password} className={`${inp(!!err.password)} pr-12`}
              onKeyUp={e => setCaps(e.getModifierState('CapsLock'))} {...f.register('password')} />
              <button type="button" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(s => !s)} className="absolute right-1 top-1 h-10 w-10 grid place-items-center text-slate-500">{show ? <EyeOff size={20} /> : <Eye size={20} />}</button></div>
            {caps && <span className="text-xs text-amber-700 font-normal flex items-center gap-1 mt-1"><AlertTriangle size={12} />Caps Lock is on</span>}
            {err.password && <span className="text-xs text-red-600 font-normal">{err.password.message}</span>}</label>
          <button disabled={f.formState.isSubmitting} className="w-full h-12 rounded-xl bg-blue-600 text-white font-medium flex items-center justify-center gap-2 disabled:opacity-60">
            {f.formState.isSubmitting && <Loader2 size={18} className="animate-spin" />}{f.formState.isSubmitting ? 'Logging in…' : 'Login'}</button>
          {tab === 'owner' && <p className="text-xs text-slate-500 text-center">Forgot your password? Contact your administrator.</p>}
        </form>
      </div>
    </div>)
}
