import { api, USE_MOCK } from './client'
import { mock } from './mock'
import type { DashboardSummary } from './types'
import { todayIST } from '../lib/dates'
export const getSummary = async (date: string = todayIST()): Promise<DashboardSummary> => {
  const r = USE_MOCK ? await mock.dashboard(date) : await api<DashboardSummary>('/dashboard/summary', { query: { date } })
  return r.data as DashboardSummary
}
