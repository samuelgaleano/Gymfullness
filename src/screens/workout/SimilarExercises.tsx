import { useId, useRef } from 'react'
import { ArrowLeftRight, ChevronDown } from 'lucide-react'
import type { Exercise } from '@/lib/types'
import { equipmentHint } from './related'

/**
 * «Similares»: a quiet pill under the exercise name that expands, inline, 2–3 exercises with the
 * same focus. Picking one swaps the current exercise keeping the routine structure.
 */
export function SimilarExercises({
  open,
  onToggle,
  options,
  caption,
  onPick,
}: {
  open: boolean
  onToggle: (open: boolean) => void
  options: Exercise[]
  caption: string
  onPick: (id: string) => void
}) {
  const panelId = useId()
  const captionId = useId()
  const toggleRef = useRef<HTMLButtonElement>(null)
  if (options.length === 0) return null

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation()
      onToggle(false)
      toggleRef.current?.focus()
    }
  }

  return (
    <div className={`wk-sim ${open ? 'wk-sim--open' : ''}`} onKeyDown={onKeyDown}>
      <button
        ref={toggleRef}
        type="button"
        className="wk-sim__toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => onToggle(!open)}
      >
        <span>Similares</span>
        <span className="wk-sim__count num" aria-hidden="true">
          {options.length}
        </span>
        <ChevronDown size={15} strokeWidth={2.4} className="wk-sim__chev" aria-hidden="true" />
      </button>
      <div id={panelId} className="wk-sim__panel" inert={!open} aria-hidden={!open}>
        <div className="wk-sim__clip">
          <div className="wk-sim__box" role="group" aria-labelledby={captionId}>
            <div id={captionId} className="wk-sim__caption">
              {caption}
            </div>
            <ul className="wk-sim__list">
              {options.map((ex) => (
                <li key={ex.id}>
                  <button type="button" className="wk-sim__item" onClick={() => onPick(ex.id)} aria-label={`Cambiar a ${ex.name}, ${equipmentHint(ex)}`}>
                    <span className="wk-sim__text">
                      <span className="wk-sim__name">{ex.name}</span>
                      <span className="wk-sim__hint">{equipmentHint(ex)}</span>
                    </span>
                    <ArrowLeftRight size={16} className="wk-sim__go" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}
