import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/font.css'
import './styles/base.css'
import './ui/ui.css'
import './styles/perf.css'
import { App } from './App'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { recoverFromStaleChunks, registerPWA } from './pwa'
import { initAuth } from './store/auth'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

registerPWA()
recoverFromStaleChunks()
// Optional cloud: restores a previous Google session (lazy SDK). No-op for guests.
{
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
  const go = () => void initAuth()
  if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 2500 })
  else setTimeout(go, 400)
}
