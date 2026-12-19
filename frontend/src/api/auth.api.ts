import { api, USE_MOCK } from './client'
import { mock } from './mock'
import type { LoginInput, User } from './types'
export const me = () => (USE_MOCK ? mock.me() : api<User>('/auth/me')).then(r => r.data)
export const login = (b: LoginInput & { as?: 'owner' | 'admin' }) => (USE_MOCK ? mock.login(b) : api<User>('/auth/login', { method: 'POST', body: b })).then(r => r.data)
export const logout = () => (USE_MOCK ? mock.logout() : api<null>('/auth/logout', { method: 'POST' })).then(() => undefined)
