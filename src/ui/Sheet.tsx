import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { IconButton } from './Button'
import { animate, canAnimate } from './motion'

export interface SheetProps {
  open: boolean
  onClose: () => void
  title?: ReactNode
  children: ReactNode
  footer?: ReactNode
  /** Hide the close (X) button — e.g. for blocking confirmations. */
  hideClose?: boolean
  labelledBy?: string
}

/** Distance (px) or flick speed (px/ms) past which a drag on the handle dismisses the sheet. */
const DISMISS_DISTANCE = 90
const DISMISS_VELOCITY = 0.55

/**
 * Bottom sheet (dialog on desktop). Springs in; closes on scrim tap, Escape, the X, or a drag down on
 * the grab handle — a slow drag past ~90 px or a quick flick. User-initiated dismissals slide out
 * before `onClose` runs; a parent closing it (`open` → false) unmounts it at once.
 */
export function Sheet({ open, onClose, title, children, footer, hideClose }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null)
  const scrimRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y0: number; y: number; t: number; v: number } | null>(null)
  const closing = useRef(false)

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  /** Animate out from wherever the sheet is (e.g. mid-drag), then hand over to the parent. */
  const dismiss = useCallback((velocity = 0) => {
    if (closing.current) return
    const el = ref.current
    const scrim = scrimRef.current
    if (!el || !canAnimate(el)) {
      onCloseRef.current()
      return
    }
    closing.current = true
    const from = el.style.transform || 'translateY(0px)'
    const h = el.getBoundingClientRect().height || 600
    // a fast flick leaves faster; never slower than a normal exit
    const ms = Math.round(Math.max(140, Math.min(260, velocity > 0 ? (h / velocity) * 0.6 : 240)))
    el.style.transform = ''
    const anims: Animation[] = []
    try {
      if (scrim) anims.push(scrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-in', fill: 'forwards' }))
      anims.push(
        el.animate([{ transform: from }, { transform: `translateY(${Math.ceil(h) + 40}px)` }], {
          duration: ms,
          easing: 'cubic-bezier(0.4, 0, 0.9, 0.6)',
          fill: 'forwards',
        }),
      )
    } catch {
      closing.current = false
      onCloseRef.current()
      return
    }
    const finish = () => {
      onCloseRef.current()
      // If the parent kept the sheet open (e.g. a blocking confirm), bring it back into view.
      requestAnimationFrame(() => {
        closing.current = false
        for (const a of anims) a.cancel()
      })
    }
    anims[anims.length - 1].finished.then(finish, finish)
  }, [])

  useEffect(() => {
    if (open) closing.current = false
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && dismiss()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // focus first focusable for a11y
    requestAnimationFrame(() => {
      const el = ref.current?.querySelector<HTMLElement>('[autofocus], input, button:not([data-close]), [tabindex]')
      el?.focus({ preventScroll: true })
    })
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, dismiss])

  if (!open) return null

  const onPointerDown = (e: React.PointerEvent) => {
    if (closing.current) return
    drag.current = { y0: e.clientY, y: e.clientY, t: e.timeStamp, v: 0 }
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    if (ref.current) ref.current.style.transition = 'none'
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || !ref.current) return
    const dt = Math.max(1, e.timeStamp - d.t)
    // smoothed instantaneous velocity (px/ms), positive = downwards
    d.v = d.v * 0.4 + ((e.clientY - d.y) / dt) * 0.6
    d.y = e.clientY
    d.t = e.timeStamp
    const dy = e.clientY - d.y0
    // rubber-band when pulled up past the resting position
    const y = dy >= 0 ? dy : -Math.sqrt(-dy) * 2
    ref.current.style.transform = `translateY(${y}px)`
    if (scrimRef.current) scrimRef.current.style.opacity = String(Math.max(0.2, 1 - Math.max(0, dy) / 500))
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || !ref.current) return
    drag.current = null
    const dy = e.clientY - d.y0
    const el = ref.current
    el.style.transition = ''
    if (dy > DISMISS_DISTANCE || (dy > 12 && d.v > DISMISS_VELOCITY)) {
      if (scrimRef.current) scrimRef.current.style.opacity = ''
      dismiss(Math.max(d.v, 0.5))
      return
    }
    // spring back to rest
    const from = el.style.transform
    el.style.transform = ''
    if (scrimRef.current) scrimRef.current.style.opacity = ''
    if (from && from !== 'translateY(0px)')
      void animate(el, [{ transform: from }, { transform: 'translateY(0px)' }], { duration: 420, easing: 'cubic-bezier(0.25, 1.15, 0.4, 1)' })
  }

  return createPortal(
    <div className="sheet-root" role="presentation">
      <div ref={scrimRef} className="sheet-scrim" onClick={() => dismiss()} />
      <div ref={ref} className="sheet" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
        <div
          className="sheet__drag"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="sheet__grab" />
        </div>
        {(title || !hideClose) && (
          <div className="sheet__head">
            <div className="sheet__title">{title}</div>
            {!hideClose && (
              <IconButton label="Cerrar" variant="glass" size="sm" onClick={() => dismiss()} data-close>
                <X size={18} />
              </IconButton>
            )}
          </div>
        )}
        <div className="sheet__body">{children}</div>
        {footer && <div className="sheet__foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
