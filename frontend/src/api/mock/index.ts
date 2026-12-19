// Used ONLY by src/api/*.api.ts when VITE_USE_MOCK=true. Never import from pages/components.
import { ApiError } from '../client'
import { MEALS, YEARS } from '../types'
import type { PricingPatch, PricingVersion, SettingsView, StudentInput, BulkBody, DailyAttendance, DailyParams, Envelope, Meal, MealStatus, Student, Totals, User, DailyAttendanceRow } from '../types'
import { todayIST } from '../../lib/dates'

const wait = () => new Promise(r => setTimeout(r, 200 + Math.random() * 400))
const has = () => document.cookie.includes('mock_session=1')
const guard = () => { if (!has()) { window.dispatchEvent(new Event('auth:expired')); throw new ApiError(401, 'UNAUTHENTICATED', 'Session expired') } }
const hash = (s: string) => { let x = 2166136261; for (const c of s) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619) } return x >>> 0 }

const FIRST = ['Rajan', 'Amit', 'Suresh', 'Vikram', 'Rohit', 'Ankit', 'Deepak', 'Manish', 'Pankaj', 'Sandeep', 'Nitish', 'Gaurav', 'Rahul', 'Arjun', 'Kunal', 'Sumit', 'Vivek', 'Aman', 'Harsh', 'Ishaan']
const LAST = ['Kumar', 'Singh', 'Sharma', 'Verma', 'Yadav', 'Gupta', 'Jha', 'Mishra', 'Prasad', 'Thakur', 'Pandey', 'Sinha', 'Roy', 'Das', 'Chaudhary']
const students: Student[] = Array.from({ length: 550 }, (_, i) => ({
  id: `s${i + 1}`, studentCode: `MS${String(i + 1).padStart(4, '0')}`,
  name: `${FIRST[i % 20]} ${LAST[(i * 7 + Math.floor(i / 20)) % 15]}`,
  roomNumber: String(101 + ((i * 7) % 360)), academicYear: YEARS[i % 4], rollNumber: `R${2100 + i}`,
  phone: `98${String(10000000 + i * 137).slice(0, 8)}`, joiningDate: '2025-07-01', leavingDate: null,
  status: i % 97 === 0 ? 'inactive' : 'active', createdAt: '2025-07-01T00:00:00Z', updatedAt: '2025-07-01T00:00:00Z',
}))

// Past dates are generated deterministically (~10% unmarked gaps); today/future start unmarked. Edits are stored.
const saved = new Map<string, DailyAttendance>()
const gen = (id: string, date: string): DailyAttendance | null => {
  if (date >= todayIST()) return null
  const st = (k: number): MealStatus => { const r = hash(id + date + k) % 100; return r < 72 ? 'ate' : r < 90 ? 'absent' : 'not_marked' }
  return { studentId: id, date, breakfast: st(0), lunch: st(1), dinner: st(2) }
}
const getAtt = (id: string, date: string) => saved.get(`${id}|${date}`) ?? gen(id, date)
const stOf = (a: DailyAttendance | null, m: Meal): MealStatus => a?.[m] ?? 'not_marked'
const ok = <T,>(data: T, meta?: Envelope<T>['meta']): Envelope<T> => ({ data, meta })
const owner: User = { id: 'u1', name: 'Mess Owner', email: 'owner@mess.test', role: 'owner' }

let cfg = { timezone: 'Asia/Kolkata', trackBreakfast: true, trackLunch: true, trackDinner: true, dueDays: 10 }
const history: PricingVersion[] = [
  { id: 'p2', dailyRate: 12000, missedDayRate: 2000, effectiveFrom: '2025-10-01', effectiveTo: null },
  { id: 'p1', dailyRate: 11000, missedDayRate: 1500, effectiveFrom: '2025-07-01', effectiveTo: '2025-09-30' },
]
const bad = (fields: Record<string, string>, status = 409, code = 'DUPLICATE_STUDENT') => new ApiError(status, code, 'Please correct the highlighted fields', fields)

export const mock = {
  async me() { await wait(); if (!has()) throw new ApiError(401, 'UNAUTHENTICATED', 'Not signed in'); return ok(owner) },
  async login(b: { identifier: string; password: string }) {
    await wait()
    if (b.identifier !== owner.email || b.password !== 'password123') throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password')
    document.cookie = 'mock_session=1; path=/; max-age=1800' // 30-min "session"; expiry yields 401s
    return ok(owner)
  },
  async logout() { await wait(); document.cookie = 'mock_session=; path=/; max-age=0'; return ok(null) },

  async listDaily(p: DailyParams) {
    await wait(); guard()
    const q = (p.search ?? '').trim().toLowerCase()
    const active = students.filter(s => s.status === 'active')
    const totals = Object.fromEntries(MEALS.map(m => [m, { not_marked: 0, ate: 0, absent: 0 }])) as Totals
    active.forEach(s => { const a = getAtt(s.id, p.date); MEALS.forEach(m => { totals[m][stOf(a, m)]++ }) })
    let list = active.filter(s => (!p.academicYear || s.academicYear === p.academicYear) &&
      (!q || s.name.toLowerCase().includes(q) || s.roomNumber.includes(q) || s.academicYear.toLowerCase().includes(q)))
    const ms: Meal[] = p.meal && p.meal !== 'all' ? [p.meal as Meal] : MEALS
    if (p.filter && p.filter !== 'all') {
      const want = p.filter === 'pending' ? 'not_marked' : p.filter
      list = list.filter(s => { const a = getAtt(s.id, p.date); return ms.some(m => stOf(a, m) === want) })
    }
    const limit = p.limit ?? 50, page = p.page ?? 1
    const rows: DailyAttendanceRow[] = list.slice((page - 1) * limit, page * limit).map(s => ({
      student: { id: s.id, studentCode: s.studentCode, name: s.name, roomNumber: s.roomNumber, academicYear: s.academicYear, rollNumber: s.rollNumber },
      attendance: getAtt(s.id, p.date),
    }))
    return ok(rows, { page, limit, total: list.length, totalPages: Math.max(1, Math.ceil(list.length / limit)), summary: totals })
  },

  async putDaily(id: string, date: string, b: Partial<Record<Meal, MealStatus>> & { notes?: string; version?: number }) {
    await wait(); guard()
    if (Math.random() < 0.03) throw new ApiError(500, 'SERVER_ERROR', 'Could not save. Please retry.')
    const cur = getAtt(id, date)
    if (b.version !== undefined && (cur?.version ?? 0) !== b.version) throw new ApiError(409, 'VERSION_CONFLICT', 'This row changed elsewhere.')
    const next: DailyAttendance = {
      studentId: id, date, breakfast: b.breakfast ?? stOf(cur, 'breakfast'), lunch: b.lunch ?? stOf(cur, 'lunch'),
      dinner: b.dinner ?? stOf(cur, 'dinner'), notes: b.notes ?? cur?.notes, updatedAt: new Date().toISOString(),
      updatedBy: owner.id, version: (cur?.version ?? 0) + 1,
    }
    saved.set(`${id}|${date}`, next)
    return ok(next)
  },

  async listStudents(p: { search?: string; academicYear?: string; status?: string; page?: number; limit?: number; sort?: string }) {
    await wait(); guard()
    const q = (p.search ?? '').toLowerCase().split(/\s+/).filter(Boolean)
    const k = (p.sort ?? 'name').replace('-', '') as keyof Student, d = (p.sort ?? '').startsWith('-') ? -1 : 1
    const l = students.filter(s => (!p.academicYear || s.academicYear === p.academicYear) && (!p.status || p.status === 'all' || s.status === p.status) &&
      q.every(t => [s.name, s.roomNumber, s.academicYear, s.studentCode].some(f => f.toLowerCase().includes(t))))
      .sort((a, b) => String(a[k]).localeCompare(String(b[k]), 'en', { numeric: true }) * d)
    const limit = p.limit ?? 25, page = p.page ?? 1
    return ok(l.slice((page - 1) * limit, page * limit), { page, limit, total: l.length, totalPages: Math.max(1, Math.ceil(l.length / limit)) })
  },
  async saveStudent(id: string | null, b: StudentInput) {
    await wait(); guard()
    if (b.rollNumber && students.some(s => s.id !== id && s.rollNumber === b.rollNumber)) throw bad({ rollNumber: 'This roll/registration number already exists' })
    if (students.some(s => s.id !== id && s.status === 'active' && s.roomNumber === b.roomNumber && s.name.toLowerCase() === b.name.toLowerCase()))
      throw bad({ name: 'An active student with this name already exists in this room' })
    const now = new Date().toISOString()
    if (id) { const s = students.find(x => x.id === id); if (!s) throw new ApiError(404, 'NOT_FOUND', 'Student not found'); Object.assign(s, b, { updatedAt: now }); return ok(s) }
    const n = students.length + 1
    const s: Student = { ...b, id: `s${n}`, studentCode: `MS${String(n).padStart(4, '0')}`, leavingDate: null, status: 'active', createdAt: now, updatedAt: now }
    students.push(s); return ok(s)
  },
  async setStudentStatus(id: string, status: 'active' | 'inactive') {
    await wait(); guard()
    const s = students.find(x => x.id === id); if (!s) throw new ApiError(404, 'NOT_FOUND', 'Student not found')
    s.status = status; s.leavingDate = status === 'inactive' ? todayIST() : null; return ok(s)
  },
  async getPricing() { await wait(); guard(); return ok<SettingsView>({ ...cfg, currentPricing: history[0], history: [...history] }) },
  async updatePricing(b: PricingPatch) {
    await wait(); guard()
    if (b.dailyRate !== undefined || b.missedDayRate !== undefined) {
      const latest = history[0], from = b.effectiveFrom ?? todayIST()
      if (from <= latest.effectiveFrom) throw bad({ effectiveFrom: `Must be after ${latest.effectiveFrom}` }, 409, 'PRICING_ORDER')
      latest.effectiveTo = new Date(Date.parse(from) - 864e5).toISOString().slice(0, 10)
      history.unshift({ id: `p${history.length + 1}`, dailyRate: b.dailyRate ?? latest.dailyRate, missedDayRate: b.missedDayRate ?? latest.missedDayRate, effectiveFrom: from, effectiveTo: null })
    }
    cfg = { ...cfg, ...Object.fromEntries(Object.entries(b).filter(([k]) => k in cfg)) }
    return ok<SettingsView>({ ...cfg, currentPricing: history[0], history: [...history] })
  },
  async dashboard(date: string) {
    await wait(); guard()
    const act = students.filter(s => s.status === 'active')
    const c = { breakfast: 0, lunch: 0, dinner: 0 }; let ate = 0, pending = 0, off = 0
    for (const s of act) {
      const a = getAtt(s.id, date)
      if (MEALS.some(m => stOf(a, m) === 'ate')) ate++
      else if (MEALS.every(m => stOf(a, m) !== 'not_marked') && MEALS.some(m => stOf(a, m) === 'off')) off++
      if (MEALS.some(m => stOf(a, m) === 'not_marked')) pending++
      MEALS.forEach(m => { if (stOf(a, m) === 'ate') c[m]++ })
    }
    return ok({ activeStudents: act.length, ateToday: ate, notEatenToday: Math.max(0, act.length - ate - off), offToday: off, breakfastCount: c.breakfast, lunchCount: c.lunch, dinnerCount: c.dinner, pendingToday: pending })
  },

  async bulk(b: BulkBody): Promise<Envelope<{ updated: number }>> {
    await wait(); guard()
    if (b.meal === 'all') { let n = 0; for (const m of MEALS) n += (await this.bulk({ ...b, meal: m })).data.updated; return ok({ updated: n }) }
    let n = 0
    const ids = b.studentIds ?? students.filter(s => s.status === 'active').map(s => s.id)
    for (const id of ids) {
      const cur = getAtt(id, b.date), s = stOf(cur, b.meal)
      if ((b.action === 'mark_all_ate' && s === 'ate') || (b.action === 'mark_off' && s === 'off')) continue
      if ((b.action === 'mark_unmarked_ate' || b.action === 'mark_unmarked_absent') && s !== 'not_marked') continue
      if (b.action === 'clear' && s === 'not_marked') continue
      const to: MealStatus = b.action === 'clear' ? 'not_marked' : b.action === 'mark_off' ? 'off' : b.action === 'mark_unmarked_absent' ? 'absent' : 'ate'
      saved.set(`${id}|${b.date}`, {
        studentId: id, date: b.date, breakfast: stOf(cur, 'breakfast'), lunch: stOf(cur, 'lunch'), dinner: stOf(cur, 'dinner'),
        [b.meal]: to, updatedAt: new Date().toISOString(), version: (cur?.version ?? 0) + 1,
      })
      n++
    }
    return ok({ updated: n })
  },
}
