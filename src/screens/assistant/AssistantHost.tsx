import { Suspense, lazy } from 'react'
import { Sparkles } from 'lucide-react'
import { openAssistant, useAssistantUi } from './assistantStore'
import './assistant.css'

const AssistantSheet = lazy(() => import('./AssistantSheet'))

/** Global mount: the sheet, loaded on first use. Entry points: the tab bar, the Home pill and the workout button. */
export function AssistantHost() {
  const everOpened = useAssistantUi((s) => s.everOpened)
  return (
    <>
      {everOpened && (
        <Suspense fallback={null}>
          <AssistantSheet />
        </Suspense>
      )}
    </>
  )
}

/** Home: glass pill "Pregúntale a tu entrenador". */
export function AssistantPill() {
  return (
    <button type="button" className="as-pill glass" onClick={() => openAssistant()}>
      <span className="as-pill__icon" aria-hidden="true">
        <Sparkles size={18} />
      </span>
      <span className="as-pill__text">
        <span className="as-pill__title">Pregúntale a tu entrenador</span>
        <span className="as-pill__sub">Habla o escribe: «80 por 10», «¿cómo voy?»</span>
      </span>
    </button>
  )
}

/** Workout: small button next to the primary action, right by the mic. */
export function AssistantWorkoutButton() {
  return (
    <button type="button" className="as-wkbtn" aria-label="Abrir asistente" onClick={() => openAssistant()}>
      <Sparkles size={22} />
    </button>
  )
}
