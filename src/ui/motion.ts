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

const SLOW_KEY = 'gf:vt-off'
let slowDevice: boolean | undefined

/**
 * View transitions snapshot the whole page and restyle it through pseudo-elements: on a weak phone that
 * costs several times the screen's own render (measured 4–5× more style recalculation at 4× CPU
 * slowdown). Skip them on devices that look weak (≤ 4 cores / ≤ 4 GB) and on devices that already
 * proved slow here (remembered in localStorage); the screens' own CSS entrance plays instead.
 */
export function isSlowDevice(): boolean {
  if (slowDevice !== undefined) return slowDevice
  let slow = false
  try {
    const n = navigator as Navigator & { deviceMemory?: number }
    if ((n.hardwareConcurrency && n.hardwareConcurrency <= 4) || (n.deviceMemory && n.deviceMemory <= 4)) slow = true
    if (localStorage.getItem(SLOW_KEY) === '1') slow = true
  } catch {
    /* storage or navigator unavailable: assume capable */
  }
  slowDevice = slow
  return slow
}

function markSlowDevice(): void {
  slowDevice = true
  try {
    localStorage.setItem(SLOW_KEY, '1')
  } catch {
    /* ignore */
  }
}

/** Test hook: forget the cached verdict. */
export function resetSlowDeviceForTests(): void {
  slowDevice = undefined
}

export function canViewTransition(): boolean {
  return typeof document !== 'undefined' && typeof document.startViewTransition === 'function' && !prefersReducedMotion() && !isSlowDevice()
}

/** While a transition runs, counts frames that took > 45 ms; a few of them mean this device cannot afford it. */
function watchTransitionJank(finished: Promise<unknown>): void {
  let last = performance.now()
  let janky = 0
  let alive = true
  const tick = (t: number) => {
    if (!alive) return
    if (t - last > 45) janky++
    last = t
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  const stop = () => {
    alive = false
    if (janky >= 3) markSlowDevice()
  }
  finished.then(stop, stop)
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
    watchTransitionJank(vt.finished)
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
