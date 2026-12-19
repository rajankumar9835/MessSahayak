import { api, USE_MOCK } from './client'
import { mock } from './mock'
import type { BulkBody, DailyAttendance, DailyAttendanceRow, DailyParams, Meal, MealStatus } from './types'
export const listDaily = (p: DailyParams) =>
  USE_MOCK ? mock.listDaily(p) : api<DailyAttendanceRow[]>('/attendance/daily', { query: { ...p, status: 'active' } })
export type PutBody = Partial<Record<Meal, MealStatus>> & { notes?: string; version?: number }
export const putDaily = (id: string, date: string, body: PutBody) =>
  (USE_MOCK ? mock.putDaily(id, date, body) : api<DailyAttendance>(`/attendance/daily/${id}/${date}`, { method: 'PUT', body })).then(r => r.data)
export const bulk = (body: BulkBody) =>
  (USE_MOCK ? mock.bulk(body) : api<{ updated: number }>('/attendance/bulk', { method: 'POST', body })).then(r => r.data)
export interface CalDay { date: string; applicable: boolean; dailyStatus: 'attended' | 'absent' | 'incomplete' | 'not_recorded' | 'off' | null; breakfast: MealStatus; lunch: MealStatus; dinner: MealStatus; version?: number }
export const getStudentMonth = (id: string, month: number, year: number) => api<{ days: CalDay[]; totals: { attendedDays: number; absentDays: number; incompleteDays: number } }>(`/attendance/student/${id}`, { query: { month, year } }).then(r => r.data)
