import { api, USE_MOCK } from './client'
import { mock } from './mock'
import type { Student, StudentInput } from './types'
export type StudentQuery = { search?: string; academicYear?: string; status?: string; page?: number; limit?: number; sort?: string }
export const listStudents = (p: StudentQuery) => (USE_MOCK ? mock.listStudents(p) : api<Student[]>('/students', { query: p }))
const clean = (b: StudentInput) => ({ ...b, rollNumber: b.rollNumber || undefined, phone: b.phone || undefined, notes: b.notes || undefined })
export const saveStudent = (id: string | null, b: StudentInput) => (USE_MOCK ? mock.saveStudent(id, clean(b))
  : api<Student>(id ? `/students/${id}` : '/students', { method: id ? 'PATCH' : 'POST', body: clean(b) })).then(r => r.data)
export const setStudentStatus = (id: string, status: 'active' | 'inactive') =>
  (USE_MOCK ? mock.setStudentStatus(id, status) : api<Student>(`/students/${id}/status`, { method: 'PATCH', body: { status } })).then(r => r.data)
export const getStudent = (id: string) => api<Student>(`/students/${id}`).then(r => r.data)
