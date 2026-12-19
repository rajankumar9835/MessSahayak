import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { getPricing, updatePricing } from '../../api/settings.api'
import { ApiError } from '../../api/client'
import { useMe } from '../../hooks/useAuth'
import { addDays, todayIST } from '../../lib/dates'
import { formatINR, rupeesToPaise } from '../../lib/money'

const amt = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Enter an amount like 120 or 120.50')
const schema = z.object({ dailyRate: amt, missedDayRate: amt, effectiveFrom: z.string(), dueDays: z.coerce.number().int().min(0).max(365),
  timezone: z.string().min(1), trackBreakfast: z.boolean(), trackLunch: z.boolean(), trackDinner: z.boolean() })
type V = z.input<typeof schema>

export default function SettingsPage() {
  const qc = useQueryClient(); const isOwner = useMe().data?.role === 'owner'
  const q = useQuery({ queryKey: ['pricing'], queryFn: getPricing })
  const f = useForm<V>({ resolver: zodResolver(schema) })
  const [saved, setSaved] = useState(false)
  const cur = q.data?.currentPricing
  useEffect(() => { if (q.data && cur) f.reset({ dailyRate: String(cur.dailyRate / 100), missedDayRate: String(cur.missedDayRate / 100), effectiveFrom: todayIST(),
    dueDays: q.data.dueDays, timezone: q.data.timezone, trackBreakfast: q.data.trackBreakfast, trackLunch: q.data.trackLunch, trackDinner: q.data.trackDinner }) }, [q.data]) // eslint-disable-line
  const m = useMutation({ mutationFn: (v: z.output<typeof schema>) => {
    const d = rupeesToPaise(v.dailyRate), x = rupeesToPaise(v.missedDayRate), rates = cur && (d !== cur.dailyRate || x !== cur.missedDayRate)
    return updatePricing({ ...(rates ? { dailyRate: d, missedDayRate: x, effectiveFrom: v.effectiveFrom } : {}), dueDays: v.dueDays, timezone: v.timezone,
      trackBreakfast: v.trackBreakfast, trackLunch: v.trackLunch, trackDinner: v.trackDinner }) },
    onSuccess: () => { setSaved(true); qc.invalidateQueries() },
    onError: e => { setSaved(false); if (e instanceof ApiError) { Object.entries(e.fields ?? {}).forEach(([k, msg]) => f.setError(k as keyof V, { message: msg })); f.setError('root', { message: e.message }) } } })
  const err = f.formState.errors; const inp = 'mt-1 w-full h-11 rounded-lg border px-3'
  return (
    <div className="p-4 space-y-4 max-w-3xl">
      <h1 className="text-xl font-semibold">Settings</h1>
      {q.isError && <div role="alert" className="rounded-lg bg-red-50 text-red-700 p-3">{(q.error as Error).message}</div>}
      {q.isLoading && <div className="h-64 rounded-lg bg-slate-100 animate-pulse" />}
      {q.data && (
        <form onSubmit={f.handleSubmit(v => { setSaved(false); m.mutate(schema.parse(v)) })} className="rounded-lg border bg-white p-4 space-y-3" noValidate>
          {!isOwner && <p className="text-sm bg-amber-50 text-amber-800 rounded p-2">Only the owner can change settings.</p>}
          {err.root && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded p-2">{err.root.message}</p>}
          {saved && <p role="status" className="text-sm text-emerald-800 bg-emerald-50 rounded p-2">Settings saved.</p>}
          <fieldset disabled={!isOwner || m.isPending} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-sm">Daily rate (₹)<input inputMode="decimal" className={inp} {...f.register('dailyRate')} />{err.dailyRate && <span className="text-xs text-red-600">{err.dailyRate.message}</span>}</label>
              <label className="block text-sm">Missed-day rate (₹)<input inputMode="decimal" className={inp} {...f.register('missedDayRate')} />{err.missedDayRate && <span className="text-xs text-red-600">{err.missedDayRate.message}</span>}</label>
              <label className="block text-sm">Effective from<input type="date" className={inp} {...f.register('effectiveFrom')} />{err.effectiveFrom && <span className="text-xs text-red-600">{err.effectiveFrom.message}</span>}</label></div>
            <p className="text-xs text-slate-600">New rates apply from the effective date and do not change finalized invoices. Bills that are not finalized yet use the newest rates straight away, in the calendar, billing and payments. Effective date is used only when the rates change.</p>
            <div className="flex flex-wrap gap-4 text-sm">{(['trackBreakfast', 'trackLunch', 'trackDinner'] as const).map(k => (
              <label key={k} className="flex items-center gap-2 h-11"><input type="checkbox" className="h-5 w-5" {...f.register(k)} />{k.replace('track', 'Track ')}</label>))}</div>
            <div className="grid grid-cols-2 gap-3"><label className="block text-sm">Invoice due after (days)<input type="number" className={inp} {...f.register('dueDays')} /></label>
              <label className="block text-sm">Timezone<input className={inp} {...f.register('timezone')} />{err.timezone && <span className="text-xs text-red-600">{err.timezone.message}</span>}</label></div>
            <button className="h-11 rounded-lg bg-blue-600 text-white px-5 disabled:opacity-60">{m.isPending ? 'Saving…' : 'Save settings'}</button>
          </fieldset>
        </form>)}
      {q.data && <div className="rounded-lg border bg-white p-4"><h2 className="font-medium mb-2">Pricing history</h2>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th className="py-1 pr-3">From</th><th className="pr-3">To</th><th className="pr-3">Daily</th><th>Missed day</th></tr></thead>
          <tbody>{q.data.history.map(h => <tr key={h.id} className="border-t"><td className="py-1.5 pr-3">{h.effectiveFrom}</td><td className="pr-3">{h.effectiveTo ?? 'Current'}</td><td className="pr-3">{formatINR(h.dailyRate)}</td><td>{formatINR(h.missedDayRate)}</td></tr>)}</tbody></table></div></div>}
    </div>)
}
