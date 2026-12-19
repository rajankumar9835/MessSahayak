import { api } from './client'
import type { Invoice } from './types'
export const previewMonth = (p: { month: number; year: number; studentId?: string; search?: string; page?: number; limit?: number }) => api<Invoice[]>('/billing/preview', { query: p })
export const generate = (month: number, year: number, studentIds?: string[]) => api<Record<string, number>>('/billing/generate', { method: 'POST', body: { month, year, studentIds } }).then(r => r.data)
export const listInvoices = (p: Record<string, unknown>) => api<Invoice[]>('/billing/invoices', { query: p }).then(r => r.data)
export const finalize = (id: string, body: { approveUnmarked?: boolean; exceptionNote?: string }) => api<Invoice>(`/billing/invoices/${id}/finalize`, { method: 'POST', body }).then(r => r.data)
export const addAdjustment = (id: string, body: { amount: number; reason: string }) => api<Invoice>(`/billing/invoices/${id}/adjustments`, { method: 'POST', body }).then(r => r.data)
export const setClearance = (id: string, body: { cleared: boolean; waive?: boolean; reason?: string }) => api<Invoice>(`/billing/invoices/${id}/clearance`, { method: 'POST', body }).then(r => r.data)
