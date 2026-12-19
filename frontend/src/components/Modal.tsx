import { useEffect, type ReactNode } from 'react'
export default function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h) }, [onClose])
  return (
    <div className="fixed inset-0 z-40 bg-black/40 grid place-items-center p-4" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="bg-white rounded-lg p-5 w-full max-w-lg max-h-[90dvh] overflow-auto">
        <h2 className="font-semibold text-lg mb-3">{title}</h2>{children}</div>
    </div>)
}
