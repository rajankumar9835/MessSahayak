import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from 'react-router-dom'
import { Plus, Search } from 'lucide-react'
import { listStudents, saveStudent, setStudentStatus } from '../../api/students.api'
import { ApiError } from '../../api/client'
import { YEARS, studentFormSchema, type Student, type StudentInput } from '../../api/types'
import { useDebounced } from '../../lib/debounce'
import { todayIST } from '../../lib/dates'
import { syncAll } from '../../lib/sync'
import Modal from '../../components/Modal'

function StudentForm({ student, onDone }: { student: Student | null; onDone: () => void }) {
  const qc = useQueryClient()
  const f = useForm<StudentInput>({ resolver: zodResolver(studentFormSchema),
    defaultValues: student ? { name: student.name, roomNumber: student.roomNumber, academicYear: student.academicYear, rollNumber: student.rollNumber ?? '', phone: student.phone ?? '', joiningDate: student.joiningDate, notes: student.notes ?? '' }
      : { academicYear: '1st Year', joiningDate: todayIST() } })
  const m = useMutation({ mutationFn: (v: StudentInput) => saveStudent(student?.id ?? null, v),
    onSuccess: () => { syncAll(qc); onDone() },
    onError: e => { if (e instanceof ApiError) { Object.entries(e.fields ?? {}).forEach(([k, msg]) => f.setError(k as keyof StudentInput, { message: msg })); f.setError('root', { message: e.fields ? 'Please correct the highlighted fields' : e.message }) } } })
  const err = f.formState.errors
  const inp = 'mt-1 w-full h-11 rounded-lg border px-3'
  const L = ({ n, label, type = 'text', req }: { n: keyof StudentInput; label: string; type?: string; req?: boolean }) => (
    <label className="block text-sm">{label}{req && ' *'}<input type={type} className={inp} {...f.register(n)} />
      {err[n] && <span className="text-xs text-red-600">{err[n]?.message}</span>}</label>)
  return (
    <form onSubmit={f.handleSubmit(v => m.mutate(v))} className="space-y-3" noValidate>
      {err.root && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded p-2">{err.root.message}</p>}
      <L n="name" label="Name" req /><div className="grid grid-cols-2 gap-3"><L n="roomNumber" label="Room" req />
        <label className="block text-sm">Year *<select className={inp} {...f.register('academicYear')}>{YEARS.map(y => <option key={y}>{y}</option>)}</select></label></div>
      <div className="grid grid-cols-2 gap-3"><L n="rollNumber" label="Roll number" /><L n="phone" label="Phone (10 digits)" type="tel" /></div>
      <L n="joiningDate" label="Joining date" type="date" req /><L n="notes" label="Notes" />
      <div className="flex justify-end gap-2 pt-1"><button type="button" onClick={onDone} className="h-11 rounded-lg border px-4">Cancel</button>
        <button disabled={m.isPending} className="h-11 rounded-lg bg-blue-600 text-white px-4 disabled:opacity-60">{m.isPending ? 'Saving…' : 'Save'}</button></div>
    </form>)
}

export default function Students() {
  const qc = useQueryClient()
  const [input, setInput] = useState(''); const search = useDebounced(input, 250)
  const [year, setYear] = useState(''); const [status, setStatus] = useState('active'); const [sort, setSort] = useState('name'); const [page, setPage] = useState(1)
  const [edit, setEdit] = useState<Student | 'new' | null>(null); const [toggle, setToggle] = useState<Student | null>(null)
  const q = useQuery({ queryKey: ['students', search, year, status, sort, page], placeholderData: keepPreviousData,
    queryFn: () => listStudents({ search, academicYear: year || undefined, status, sort, page, limit: 25 }) })
  const tg = useMutation({ mutationFn: (s: Student) => setStudentStatus(s.id, s.status === 'active' ? 'inactive' : 'active'),
    onSuccess: () => { syncAll(qc); setToggle(null) } })
  const rows = q.data?.data ?? []; const meta = q.data?.meta
  const reset = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPage(1) }
  const sel = 'h-11 rounded-lg border px-2 text-base'
  return (
    <div className="p-4 space-y-3 max-w-5xl">
      <div className="flex items-center justify-between"><h1 className="text-xl font-semibold">Students</h1>
        <button onClick={() => setEdit('new')} className="h-11 rounded-lg bg-blue-600 text-white px-4 flex items-center gap-1"><Plus size={18} />Add student</button></div>
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px]"><Search size={18} className="absolute left-3 top-3 text-slate-400" />
          <input aria-label="Search students" value={input} onChange={e => reset(setInput)(e.target.value)} placeholder="Name, room, year or code" className="w-full h-11 rounded-lg border pl-10 pr-3" /></div>
        <select aria-label="Year" className={sel} value={year} onChange={e => reset(setYear)(e.target.value)}><option value="">All years</option>{YEARS.map(y => <option key={y}>{y}</option>)}</select>
        <select aria-label="Status" className={sel} value={status} onChange={e => reset(setStatus)(e.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option></select>
        <select aria-label="Sort" className={sel} value={sort} onChange={e => reset(setSort)(e.target.value)}>
          <option value="name">Name A–Z</option><option value="-name">Name Z–A</option><option value="roomNumber">Room ↑</option><option value="-roomNumber">Room ↓</option><option value="-joiningDate">Newest</option></select>
      </div>
      {q.isError && <div role="alert" className="rounded-lg bg-red-50 text-red-700 p-3">{(q.error as Error).message} <button className="underline" onClick={() => q.refetch()}>Retry</button></div>}
      {q.isLoading && Array.from({ length: 5 }, (_, i) => <div key={i} className="h-16 rounded-lg bg-slate-100 animate-pulse" />)}
      {!q.isLoading && rows.length === 0 && <p className="text-center text-slate-500 py-12">No students found.</p>}
      <div className="space-y-2">{rows.map(s => (
        <div key={s.id} className="rounded-lg border bg-white p-3 flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="flex-1 min-w-0"><div className="font-medium truncate"><Link to={`/students/${s.id}`} className="hover:underline">{s.name}</Link> <span className="text-xs text-slate-500">{s.studentCode}</span>
            {s.status === 'inactive' && <span className="ml-2 text-xs rounded bg-slate-200 px-1.5 py-0.5">Inactive</span>}</div>
            <div className="text-sm text-slate-500">Room {s.roomNumber} · {s.academicYear}{s.rollNumber ? ` · ${s.rollNumber}` : ''}{s.phone ? ` · ${s.phone}` : ''} · Joined {s.joiningDate}</div></div>
          <div className="flex gap-2"><button onClick={() => setEdit(s)} className="h-11 rounded-lg border px-3">Edit</button>
            <button onClick={() => setToggle(s)} className="h-11 rounded-lg border px-3">{s.status === 'active' ? 'Deactivate' : 'Activate'}</button></div>
        </div>))}</div>
      {meta && <div className="flex items-center justify-between text-sm"><span>{meta.total} students · page {meta.page} of {meta.totalPages}</span>
        <div className="flex gap-2"><button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="h-11 rounded-lg border px-4 disabled:opacity-40">Previous</button>
          <button disabled={page >= meta.totalPages} onClick={() => setPage(p => p + 1)} className="h-11 rounded-lg border px-4 disabled:opacity-40">Next</button></div></div>}
      {edit && <Modal title={edit === 'new' ? 'Add student' : 'Edit student'} onClose={() => setEdit(null)}><StudentForm student={edit === 'new' ? null : edit} onDone={() => setEdit(null)} /></Modal>}
      {toggle && <Modal title={`${toggle.status === 'active' ? 'Deactivate' : 'Activate'} ${toggle.name}?`} onClose={() => setToggle(null)}>
        <p className="text-sm mb-3">{toggle.status === 'active' ? 'They will no longer appear in daily attendance; their history and bills are kept. Today becomes their leaving date.' : 'They will appear in daily attendance again.'}</p>
        {tg.isError && <p role="alert" className="text-sm text-red-700 mb-2">{(tg.error as Error).message}</p>}
        <div className="flex justify-end gap-2"><button onClick={() => setToggle(null)} className="h-11 rounded-lg border px-4">Cancel</button>
          <button disabled={tg.isPending} onClick={() => tg.mutate(toggle)} className="h-11 rounded-lg bg-blue-600 text-white px-4 disabled:opacity-60">{tg.isPending ? 'Working…' : 'Confirm'}</button></div></Modal>}
    </div>)
}
