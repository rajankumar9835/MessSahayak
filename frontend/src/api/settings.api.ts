import { api, USE_MOCK } from './client'
import { mock } from './mock'
import type { PricingPatch, SettingsView } from './types'
export const getPricing = () => (USE_MOCK ? mock.getPricing() : api<SettingsView>('/settings/pricing')).then(r => r.data)
export const updatePricing = (b: PricingPatch) =>
  (USE_MOCK ? mock.updatePricing(b) : api<SettingsView>('/settings/pricing', { method: 'PATCH', body: b })).then(r => r.data)
