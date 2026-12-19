import { api } from './client'
export interface MessOwner { id: string; name: string; email: string; mobile?: string; isActive: boolean }
export interface MessRow { id: string; messName: string; isActive: boolean; createdAt: string; owner: MessOwner | null }
export interface MessInput { messName: string; ownerName: string; mobile: string; email: string; password: string }
export const listMesses = () => api<MessRow[]>('/admin/messes').then(r => r.data)
export const createMess = (b: MessInput) => api<MessRow>('/admin/messes', { method: 'POST', body: b }).then(r => r.data)
export const updateMess = (id: string, b: Partial<Omit<MessInput, 'password'>> & { isActive?: boolean }) => api<MessRow>(`/admin/messes/${id}`, { method: 'PATCH', body: b }).then(r => r.data)
export const resetOwnerPassword = (id: string, password: string) => api<{ reset: boolean }>(`/admin/messes/${id}/reset-password`, { method: 'POST', body: { password } }).then(r => r.data)
