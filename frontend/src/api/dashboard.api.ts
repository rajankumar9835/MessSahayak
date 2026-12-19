import { api, USE_MOCK } from './client'
import { mock } from './mock'
import type { DashboardSummary } from './types'
import { todayIST } from '../lib/dates'
export const getSummary = (date: string = todayIST()) =>
  (USE_MOCK ? mock.dashboard(date) : api<DashboardSummary>('/dashboard/summary', { query: { date } })).then(r => r.data)
