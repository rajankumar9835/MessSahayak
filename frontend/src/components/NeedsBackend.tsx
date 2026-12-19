import { USE_MOCK } from '../api/client'
export default function NeedsBackend() {
  return USE_MOCK ? <p className="m-4 rounded-lg bg-amber-50 text-amber-800 p-3 text-sm">This page works only with the real backend. Set VITE_USE_MOCK=false in frontend/.env and restart.</p> : null
}
