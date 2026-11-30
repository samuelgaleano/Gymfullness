/** Service worker registration (offline + installable). Auto-updates silently. */
export function registerPWA() {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return
  // Registering starts a ~1.2 MB precache download + parse: do it after the page loaded and the main thread
  // went idle, so it never competes with the first screens (the app works online without it).
  const start = () => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
    const go = () =>
      import('virtual:pwa-register')
        .then(({ registerSW }) => {
          registerSW({ immediate: true })
        })
        .catch(() => {
          /* offline support is best-effort */
        })
    if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 5000 })
    else setTimeout(go, 1500)
  }
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
}

/**
 * After a deploy, an already-open tab can ask for a lazy chunk whose hashed file is gone.
 * Reload once (state is persisted, workouts resume) instead of leaving a blank screen.
 */
export function recoverFromStaleChunks() {
  window.addEventListener('vite:preloadError', (e) => {
    try {
      if (sessionStorage.getItem('gf:chunk-reload')) return
      sessionStorage.setItem('gf:chunk-reload', '1')
    } catch {
      /* storage unavailable: still try once */
    }
    e.preventDefault()
    location.reload()
  })
}
