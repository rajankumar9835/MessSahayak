import { api } from './client'
import type { Payment } from './types'
export const listPayments = (p: Record<string, unknown>) => api<Payment[]>('/payments', { query: p })
export const createPayment = (b: Record<string, unknown>) => api<Payment>('/payments', { method: 'POST', body: b })
export const reversePayment = (id: string, reason: string) => api<Payment>(`/payments/${id}/reverse`, { method: 'POST', body: { reason } }).then(r => r.data)
