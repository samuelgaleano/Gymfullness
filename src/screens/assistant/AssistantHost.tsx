import { Suspense, lazy } from 'react'
import { useAssistantUi } from './assistantStore'
import './assistant.css'

const AssistantSheet = lazy(() => import('./AssistantSheet'))

/** Global mount: the sheet, loaded on first use. Entry points: the tab bar, the Home composer and the workout voice dock. */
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

/**
 * Workout: the assistant entry now lives in the voice dock (hint row "Asistente" next to the one mic, and every
 * utterance that is not a set is answered there), so the bottom bar keeps exactly two controls. Kept as a no-op so
 * screens that still render it don't show a second assistant/mic button.
 */
export function AssistantWorkoutButton(): null {
  return null
}
