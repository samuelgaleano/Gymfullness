import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { CheckCircle2, Info, Trophy, AlertCircle } from 'lucide-react'
import { canAnimate } from './motion'

export type ToastKind = 'success' | 'info' | 'pr' | 'error'

interface ToastItem {
  id: number
  kind: ToastKind
  message: string
  actionLabel?: string
  onAction?: () => void
  duration: number
}

interface ToastState {
  items: ToastItem[]
  push: (t: Omit<ToastItem, 'id' | 'duration'> & { duration?: number }) => number
  dismiss: (id: number) => void
}

let seq = 1
const useToasts = create<ToastState>((set) => ({
  items: [],
  push: (t) => {
    const id = seq++
    // one visible toast at a time (stacked toasts covered the header) — newest wins
    set(() => ({ items: [{ duration: 3200, ...t, id }] }))
    return id
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
}))

/** Fire-and-forget toast. `toast.success('Serie guardada', { actionLabel: 'Deshacer', onAction })`. */
export const toast = {
  show: (message: string, opts: Partial<Omit<ToastItem, 'id' | 'message'>> = {}) =>
    useToasts.getState().push({ kind: 'info', message, ...opts }),
  success: (message: string, opts: Partial<Omit<ToastItem, 'id' | 'message' | 'kind'>> = {}) =>
    useToasts.getState().push({ kind: 'success', message, ...opts }),
  pr: (message: string, opts: Partial<Omit<ToastItem, 'id' | 'message' | 'kind'>> = {}) =>
    useToasts.getState().push({ kind: 'pr', message, duration: 4200, ...opts }),
  error: (message: string, opts: Partial<Omit<ToastItem, 'id' | 'message' | 'kind'>> = {}) =>
    useToasts.getState().push({ kind: 'error', message, duration: 4500, ...opts }),
  dismiss: (id: number) => useToasts.getState().dismiss(id),
}

const ICONS = { success: CheckCircle2, info: Info, pr: Trophy, error: AlertCircle }

/** Exit length; matches `.toast--leaving` in ui.css. */
const LEAVE_MS = 200

function ToastView({ item }: { item: ToastItem }) {
  const dismissNow = useToasts((s) => s.dismiss)
  const ref = useRef<HTMLDivElement>(null)
  const [leaving, setLeaving] = useState(false)
  // slide/fade out, then remove (instantly where animations are off)
  const leave = useRef(() => {})
  leave.current = () => {
    if (!canAnimate(ref.current)) return dismissNow(item.id)
    setLeaving(true)
  }
  useEffect(() => {
    if (!leaving) return
    const t = setTimeout(() => dismissNow(item.id), LEAVE_MS)
    return () => clearTimeout(t)
  }, [leaving, item.id, dismissNow])
  useEffect(() => {
    const t = setTimeout(() => leave.current(), item.duration)
    return () => clearTimeout(t)
  }, [item.id, item.duration])
  const Icon = ICONS[item.kind]
  return (
    <div
      ref={ref}
      className={`toast glass toast--${item.kind}${leaving ? ' toast--leaving' : ''}`}
      role="status"
      onClick={() => !item.onAction && leave.current()}
    >
      <Icon size={20} className="toast__icon" />
      <span>{item.message}</span>
      {item.actionLabel && (
        <button
          className="toast__action"
          onClick={(e) => {
            e.stopPropagation()
            item.onAction?.()
            dismissNow(item.id)
          }}
        >
          {item.actionLabel}
        </button>
      )}
    </div>
  )
}

export function Toaster() {
  const items = useToasts((s) => s.items)
  return (
    <div className="toaster" aria-live="polite">
      {items.map((t) => (
        <ToastView key={t.id} item={t} />
      ))}
    </div>
  )
}
