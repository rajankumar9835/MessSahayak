import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Loader2, Minus, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react'
import { bulk, putDaily } from '../../api/attendance.api'
import { ApiError } from '../../api/client'
import { MEALS, YEARS, type BulkBody, type DailyAttendance, type DailyAttendanceRow as Row, type Meal, type MealStatus } from '../../api/types'
import { useDailyRows, useDayTotals } from '../../hooks/useAttendance'
import { useDebounced } from '../../lib/debounce'
import { addDays, todayIST } from '../../lib/dates'
import { syncAll } from '../../lib/sync'

type RowState = { k: 'saving' } | { k: 'saved'; at: string } | { k: 'failed'; msg: string; retry: () => void } | { k: 'conflict' }
type Filter = 'all' | 'pending' | 'ate' | 'absent'
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const OffIcon = (_: { size?: number }) => <span className="text-xs font-bold">OFF</span>
const TITLES: Record<BulkBody['action'], string> = { mark_all_ate: 'Mark all Ate for', mark_unmarked_ate: 'Mark unmarked as Ate for', mark_unmarked_absent: 'Mark unmarked as Absent for', mark_off: 'Set mess OFF for', clear: 'Unmark all' }
const OPTS = [
  { s: 'ate' as const, Icon: Check, label: 'Ate', on: 'bg-emerald-600 text-white' },
  { s: 'absent' as const, Icon: X, label: 'Absent', on: 'bg-red-600 text-white' },
  { s: 'off' as const, Icon: OffIcon, label: 'Mess off', on: 'bg-amber-500 text-white' },
]

function Hl({ t, q }: { t: string; q: string }) {
  const i = q ? t.toLowerCase().indexOf(q.toLowerCase()) : -1
  return i < 0 ? <>{t}</> : <>{t.slice(0, i)}<mark className="bg-yellow-200 rounded">{t.slice(i, i + q.length)}</mark>{t.slice(i + q.length)}</>
}

function Seg({ meal, value, r, disabled, onSet }: { meal: Meal; value: MealStatus; r: Row; disabled: boolean; onSet: (s: MealStatus) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 sm:block">
      <div className="text-sm sm:text-[11px] text-slate-600 sm:text-slate-500 sm:mb-0.5">{cap(meal)}</div>
      <div role="group" aria-label={cap(meal)} className="flex shrink-0 rounded-lg overflow-hidden border border-slate-300">
        {OPTS.map(({ s, Icon, label, on }) => {
          const active = value === s
          return (
            <button key={s} type="button" disabled={disabled} aria-pressed={active} title={label}
              aria-label={`${cap(meal)}: ${label} for ${r.student.name}, Room ${r.student.roomNumber}`}
              onClick={() => onSet(active ? 'not_marked' : s)}
              className={`h-11 w-11 grid place-items-center border-r last:border-r-0 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-60 ${active ? on : 'bg-white text-slate-400 hover:bg-slate-50'}`}>
              <Icon size={18} /></button>)
        })}
      </div>
    </div>)
}

function Tag({ s, onReload }: { s?: RowState; onReload: () => void }) {
  if (!s) return <span className="text-xs text-slate-400">—</span>
  if (s.k === 'saving') return <span className="flex items-center gap-1 text-xs text-slate-500"><Loader2 size={14} className="animate-spin" />Saving…</span>
  if (s.k === 'saved') return <span className="flex items-center gap-1 text-xs text-emerald-700"><Check size={14} />Saved · updated {s.at}</span>
  if (s.k === 'failed') return <span className="flex items-center gap-1 text-xs text-red-700"><AlertTriangle size={14} />{s.msg}
    <button onClick={s.retry} className="ml-1 underline font-medium">Retry</button></span>
  return <span className="flex items-center gap-1 text-xs text-amber-700"><AlertTriangle size={14} />Changed elsewhere
    <button onClick={onReload} className="ml-1 underline font-medium flex items-center gap-0.5"><RefreshCw size={12} />Reload row</button></span>
}

export default function TodayAttendance() {
  const qc = useQueryClient()
  const [date, setDate] = useState(todayIST())
  const [input, setInput] = useState(''); const search = useDebounced(input, 250)
  const [year, setYear] = useState(''); const [filter, setFilter] = useState<Filter>('all'); const [meal, setMeal] = useState<'all' | Meal>('all')
  const q = useDailyRows({ date, search, academicYear: year || undefined, filter, meal })
  const totals = useDayTotals(date).data
  const rows = q.data?.pages.flatMap(p => p.data) ?? []
  const total = q.data?.pages[0]?.meta?.total ?? 0
  const [local, setLocal] = useState<Record<string, DailyAttendance>>({})
  const [opt, setOpt] = useState<Record<string, Partial<Record<Meal, MealStatus>>>>({})
  const [st, setSt] = useState<Record<string, RowState>>({})
  const [bulkMeal, setBulkMeal] = useState<Meal | 'all'>('lunch')
  const [confirm, setConfirm] = useState<null | BulkBody['action']>(null)
  const [busy, setBusy] = useState(false); const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [showFilters, setShowFilters] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null); const listRef = useRef<HTMLDivElement>(null)
  const resetLocal = () => { setLocal({}); setOpt({}); setSt({}) }
  useEffect(resetLocal, [date])

  const cur = (r: Row, m: Meal): MealStatus => opt[r.student.id]?.[m] ?? (local[r.student.id] ?? r.attendance)?.[m] ?? 'not_marked'
  const dropOpt = (id: string, m: Meal) => setOpt(o => { const { [m]: _, ...rest } = o[id] ?? {}; return { ...o, [id]: rest } })

  const save = async (r: Row, m: Meal, status: MealStatus) => {
    const id = r.student.id, base = local[id] ?? r.attendance
    setOpt(o => ({ ...o, [id]: { ...o[id], [m]: status } })); setSt(s => ({ ...s, [id]: { k: 'saving' } }))
    try {
      const res = await putDaily(id, date, { [m]: status, version: base?.version })
      setLocal(l => ({ ...l, [id]: res })); dropOpt(id, m)
      setSt(s => ({ ...s, [id]: { k: 'saved', at: format(new Date(res.updatedAt ?? Date.now()), 'HH:mm') } }))
      syncAll(qc, { keepList: true })
    } catch (e) {
      dropOpt(id, m) // roll back
      const conflict = e instanceof ApiError && e.status === 409
      setSt(s => ({ ...s, [id]: conflict ? { k: 'conflict' } : { k: 'failed', msg: e instanceof Error ? e.message : 'Failed', retry: () => save(r, m, status) } }))
    }
  }
  const reload = (id: string) => {
    setLocal(l => { const { [id]: _, ...rest } = l; return rest }); setOpt(o => { const { [id]: _, ...rest } = o; return rest })
    setSt(s => { const { [id]: _, ...rest } = s; return rest }); qc.invalidateQueries({ queryKey: ['daily'] })
  }

  const sel: Meal[] = bulkMeal === 'all' ? MEALS : [bulkMeal]
  const sumOf = (k: MealStatus) => sel.reduce((n, m) => n + (totals?.[m]?.[k] ?? 0), 0)
  const nm = sumOf('not_marked'), off = sumOf('off'), ate = sumOf('ate'), ab = sumOf('absent')
  const counts = { mark_all_ate: nm + ab + off, mark_unmarked_ate: nm, mark_unmarked_absent: nm, mark_off: ate + ab + nm, clear: ate + ab + off }
  const runBulk = async () => {
    if (!confirm) return
    setBusy(true)
    try {
      const r = await bulk({ date, meal: bulkMeal, action: confirm })
      setNotice({ ok: true, text: `${r.updated} entries updated (${bulkMeal === 'all' ? 'all meals' : bulkMeal}).` }); resetLocal()
      syncAll(qc)
    } catch (e) { setNotice({ ok: false, text: e instanceof Error ? e.message : 'Bulk update failed' }) }
    setBusy(false); setConfirm(null)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && e.target === searchRef.current) setInput('')
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const els = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])
    const idx = els.findIndex(el => el.contains(e.target as Node))
    const next = e.key === 'ArrowDown' ? els[idx + 1] : idx > 0 ? els[idx - 1] : undefined
    if (e.target === searchRef.current && e.key === 'ArrowDown') els[0]?.querySelector('button')?.focus()
    else if (next) next.querySelector('button')?.focus()
    else return
    e.preventDefault()
  }
  const shown = meal === 'all' ? MEALS : [meal]
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm ${on ? 'bg-blue-600 text-white border-blue-600' : 'bg-white hover:bg-slate-50'}`

  return (
    <div onKeyDown={onKey}>
      <div className="sticky top-0 z-10 bg-white border-b p-3 space-y-2">
        <div className="relative">
          <Search size={18} className="absolute left-3 top-3 text-slate-400" />
          <input ref={searchRef} autoFocus value={input} onChange={e => setInput(e.target.value)} aria-label="Search students"
            placeholder="Search name, room or year…" className="w-full h-12 rounded-lg border pl-10 pr-10 text-lg" />
          {input && <button aria-label="Clear search" onClick={() => setInput('')} className="absolute right-3 top-3"><X size={20} /></button>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button aria-label="Previous day" onClick={() => setDate(addDays(date, -1))} className="h-10 w-10 grid place-items-center rounded-lg border"><ChevronLeft size={18} /></button>
            <input type="date" aria-label="Date" value={date} onChange={e => e.target.value && setDate(e.target.value)} className="h-10 rounded-lg border px-2 text-base" />
            <button aria-label="Next day" onClick={() => setDate(addDays(date, 1))} className="h-10 w-10 grid place-items-center rounded-lg border"><ChevronRight size={18} /></button>
            <button onClick={() => setDate(todayIST())} className="h-10 rounded-lg border px-3 text-sm">Today</button>
          </div>
          <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(v => !v)} className="md:hidden h-10 rounded-lg border px-3 text-sm flex items-center gap-1.5"><SlidersHorizontal size={16} />Filters</button>
          <div className={`${showFilters ? 'flex' : 'hidden'} md:flex flex-wrap items-center gap-2 w-full md:w-auto`}>
          <select aria-label="Academic year" value={year} onChange={e => setYear(e.target.value)} className="h-10 rounded-lg border px-2 text-base">
            <option value="">All years</option>{YEARS.map(y => <option key={y}>{y}</option>)}</select>
          <select aria-label="Meal focus" value={meal} onChange={e => setMeal(e.target.value as 'all' | Meal)} className="h-10 rounded-lg border px-2 text-base">
            <option value="all">All meals</option>{MEALS.map(m => <option key={m} value={m}>{cap(m)}</option>)}</select>
          <div className="flex flex-wrap gap-1.5">{(['all', 'pending', 'ate', 'absent'] as Filter[]).map(f => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)} className={chip(filter === f)}>{cap(f)}</button>))}</div>
          </div>
        </div>
      </div>

      <div className="p-3 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">{MEALS.map(m => (
          <div key={m} className="rounded-lg border bg-white p-3 text-sm">
            <div className="font-medium mb-1">{cap(m)}</div>
            {totals ? <div className="flex gap-3">
              <span className="text-emerald-700">✓ Ate {totals[m].ate}</span><span className="text-red-700">✗ Absent {totals[m].absent}</span>
              <span className="text-amber-700">OFF {totals[m].off ?? 0}</span><span className="text-slate-500">— Unmarked {totals[m].not_marked}</span></div> : <div className="h-5 bg-slate-100 rounded animate-pulse" />}
          </div>))}</div>

        <div className="rounded-lg border bg-white p-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Bulk:</span>
          <select aria-label="Bulk meal" value={bulkMeal} onChange={e => setBulkMeal(e.target.value as Meal | 'all')} className="h-10 rounded-lg border px-2 text-base">
            <option value="all">All meals</option>{MEALS.map(m => <option key={m} value={m}>{cap(m)}</option>)}</select>
          <button onClick={() => setConfirm('mark_all_ate')} className="h-10 rounded-lg border px-3 hover:bg-slate-50">Mark all Ate</button>
          <button onClick={() => setConfirm('mark_unmarked_absent')} className="h-10 rounded-lg border px-3 hover:bg-slate-50">Mark unmarked as Absent</button>
          <button onClick={() => setConfirm('mark_off')} className="h-10 rounded-lg border border-amber-400 text-amber-800 px-3 hover:bg-amber-50">Mess off…</button>
        </div>
        {notice && <p role="status" className={`rounded-lg p-2 text-sm ${notice.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{notice.text}</p>}

        <p className="text-sm text-slate-500" aria-live="polite">{q.isFetching ? 'Loading…' : `${total} student${total === 1 ? '' : 's'}`}</p>
        <div ref={listRef} className="space-y-2">
          {q.isLoading && Array.from({ length: 6 }, (_, i) => <div key={i} className="h-20 rounded-lg bg-slate-100 animate-pulse" />)}
          {q.isError && <div role="alert" className="rounded-lg bg-red-50 text-red-700 p-3">{(q.error as Error).message} <button className="underline" onClick={() => q.refetch()}>Retry</button></div>}
          {!q.isLoading && !q.isError && rows.length === 0 && <div className="text-center text-slate-500 py-12">No students match these filters.</div>}
          {rows.map(r => {
            const id = r.student.id, s = st[id]
            return (
              <div key={id} data-row className="rounded-lg border bg-white p-3 flex flex-col md:flex-row md:items-center gap-3">
                <div className="md:w-72 min-w-0">
                  <div className="font-medium truncate"><Hl t={r.student.name} q={search} /></div>
                  <div className="text-sm text-slate-500">Room <Hl t={r.student.roomNumber} q={search} /> · <Hl t={r.student.academicYear} q={search} /> · {r.student.rollNumber ?? ''}</div>
                </div>
                <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 sm:gap-3 flex-1">{shown.map(m => (
                  <Seg key={m} meal={m} r={r} value={cur(r, m)} disabled={s?.k === 'saving'}
                    onSet={status => status !== cur(r, m) && save(r, m, status)} />))}</div>
                <div className="md:w-56" aria-live="polite"><Tag s={s} onReload={() => reload(id)} /></div>
              </div>)
          })}
        </div>
        {q.hasNextPage && <button onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}
          className="w-full h-11 rounded-lg border bg-white hover:bg-slate-50">{q.isFetchingNextPage ? 'Loading…' : `Load more (${rows.length} of ${total})`}</button>}
      </div>

      {confirm && (
        <div className="fixed inset-0 z-40 bg-black/40 grid place-items-center p-4" onKeyDown={e => e.key === 'Escape' && setConfirm(null)}>
          <div role="dialog" aria-modal="true" aria-label="Confirm bulk action" className="bg-white rounded-lg p-5 max-w-md w-full max-h-[90dvh] overflow-auto space-y-3">
            <h2 className="font-semibold text-lg">{`${TITLES[confirm]} ${bulkMeal === 'all' ? 'all meals' : bulkMeal}?`}</h2>
            <p className="text-sm">This will change <b>{counts[confirm]}</b> {bulkMeal === 'all' ? 'meal entries (breakfast, lunch and dinner)' : 'students'} for <b>{bulkMeal === 'all' ? 'all meals' : bulkMeal}</b> on <b>{date}</b>.{bulkMeal !== 'all' && ' Other meals are not affected.'}</p>
            {confirm === 'mark_off' && <p className="text-sm text-amber-800 bg-amber-50 rounded p-2">Warning: this overwrites Ate and Absent for this meal. A day with every meal OFF has no meal charge and no service charge.</p>}
            <div className="flex justify-end gap-2">
              <button autoFocus onClick={() => setConfirm(null)} className="h-10 rounded-lg border px-4">Cancel</button>
              <button onClick={runBulk} disabled={busy} className={`h-10 rounded-lg px-4 text-white disabled:opacity-60 ${confirm === 'mark_off' ? 'bg-amber-600' : 'bg-blue-600'}`}>{busy ? 'Working…' : 'Confirm'}</button>
            </div>
          </div>
        </div>)}
    </div>)
}
