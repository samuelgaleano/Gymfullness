import { flushSync } from 'react-dom'

/**
 * Tiny motion layer (no deps). Page transitions use the View Transitions API when the browser has it
 * and the user has not asked for reduced motion; otherwise navigation is instant and each screen's
 * CSS entrance (base.css: screen-in / rise-in) plays instead. The look of every transition lives in
 * base.css (`::view-transition-*`), keyed by `html[data-nav]`.
 */

export type NavKind = 'tab' | 'push' | 'back'

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function canViewTransition(): boolean {
  return typeof document !== 'undefined' && typeof document.startViewTransition === 'function' && !prefersReducedMotion()
}

/** How deep a route sits: tabs 0, full-screen flows 1, detail pages 2. Drives push/back direction. */
export function routeDepth(path: string): number {
  const p = path.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  const segs = p.split('/').filter(Boolean)
  if (segs.length >= 2) return 2
  if (p === '/exercises' || p === '/workout') return 1
  return 0
}

export function navKind(from: string, to: string): NavKind {
  const a = routeDepth(from)
  const b = routeDepth(to)
  if (b > a) return 'push'
  if (b < a) return 'back'
  return 'tab'
}

let running = 0

/**
 * The view transition already animates the page in: jump the new screen's own one-shot CSS entrances
 * (screen-in, rise-in, …) to their end so they don't play a second time. Looping animations are left alone.
 */
function finishEntrances(): void {
  const frame = document.querySelector('.app-frame')
  if (!frame || typeof frame.getAnimations !== 'function') return
  for (const a of frame.getAnimations({ subtree: true })) {
    const t = a.effect?.getTiming()
    if (t && t.iterations !== Infinity && typeof CSSAnimation !== 'undefined' && a instanceof CSSAnimation) a.finish()
  }
}

/** Runs a DOM-changing update inside a view transition (or directly when unsupported). */
export function withViewTransition(update: () => void, kind: NavKind = 'tab'): void {
  if (!canViewTransition()) {
    update()
    return
  }
  const root = document.documentElement
  root.dataset.nav = kind
  running++
  const done = () => {
    running = Math.max(0, running - 1)
    if (running === 0) delete root.dataset.nav
  }
  try {
    const vt = document.startViewTransition(() => {
      flushSync(update)
      finishEntrances()
    })
    // A transition can be skipped (another navigation started, tab hidden): never leak a rejection.
    vt.ready.catch(() => {})
    vt.updateCallbackDone.catch(() => {})
    vt.finished.then(done, done)
  } catch {
    done()
    update()
  }
}

type Preloader = (path: string) => Promise<unknown> | undefined
let preloadRoute: Preloader = () => undefined

/**
 * Lets the app say how to load a route's code before navigating to it, so a page transition captures
 * the real screen instead of a loading spinner. Return undefined when the route is already loaded.
 */
export function setRoutePreloader(fn: Preloader): void {
  preloadRoute = fn
}

/** wouter `aroundNav`: animate in-app navigations; redirects (replace) stay instant. */
export function aroundNav(
  navigate: (to: string, options?: { replace?: boolean; transition?: boolean }) => void,
  to: string,
  options?: { replace?: boolean; transition?: boolean },
): void {
  if (options?.replace || typeof window === 'undefined') {
    navigate(to, options)
    return
  }
  const from = window.location.pathname
  if (from === to) {
    navigate(to, options)
    return
  }
  const kind = navKind(from, to)
  const go = () => withViewTransition(() => navigate(to, options), kind)
  let pending: Promise<unknown> | undefined
  try {
    pending = preloadRoute(to)
  } catch {
    pending = undefined
  }
  if (!pending) return go()
  // never hold a navigation hostage: if the chunk is slow or fails, go anyway
  let went = false
  const once = () => {
    if (went) return
    went = true
    go()
  }
  pending.then(once, once)
  setTimeout(once, 600)
}

/**
 * Briefly animates an element with the Web Animations API (no-op where unsupported or with reduced
 * motion). Returns the animation's `finished` promise, or a resolved one.
 */
export function animate(el: Element | null | undefined, keyframes: Keyframe[], options: KeyframeAnimationOptions): Promise<unknown> {
  if (!el || typeof (el as HTMLElement).animate !== 'function' || prefersReducedMotion()) return Promise.resolve()
  try {
    return (el as HTMLElement).animate(keyframes, options).finished.catch(() => {})
  } catch {
    return Promise.resolve()
  }
}

/** True when WAAPI exits can run (a real browser without reduced motion). */
export function canAnimate(el: Element | null | undefined): boolean {
  return !!el && typeof (el as HTMLElement).animate === 'function' && !prefersReducedMotion()
}
