import { Suspense, lazy, useEffect, useRef } from 'react'
import { Route, Router, Switch, Redirect, useLocation } from 'wouter'
import { useApp } from '@/store/app'
import { TabBar, Toaster, Spinner } from '@/ui'
import { ActiveWorkoutPill } from '@/screens/workout/ActiveWorkoutPill'
import { AssistantHost } from '@/screens/assistant'
import { aroundNav, setRoutePreloader } from '@/ui/motion'

// Route chunks: lazy for the first paint, then prefetched on idle so page transitions never flash a spinner.
const routes = {
  home: () => import('@/screens/home/HomeScreen'),
  welcome: () => import('@/screens/welcome/WelcomeScreen'),
  routines: () => import('@/screens/routines/RoutinesScreen'),
  routineEditor: () => import('@/screens/routines/RoutineEditorScreen'),
  exercises: () => import('@/screens/exercises/ExerciseLibraryScreen'),
  exerciseDetail: () => import('@/screens/exercises/ExerciseDetailScreen'),
  workout: () => import('@/screens/workout/WorkoutScreen'),
  summary: () => import('@/screens/summary/SummaryScreen'),
  progress: () => import('@/screens/progress/ProgressScreen'),
  profile: () => import('@/screens/profile/ProfileScreen'),
}
type RouteKey = keyof typeof routes
type RouteModule = { default: React.ComponentType }
const modules = new Map<RouteKey, RouteModule>()
const loaded = { has: (k: RouteKey) => modules.has(k) }
const load = (k: RouteKey): Promise<RouteModule> =>
  (routes[k]() as Promise<RouteModule>).then((m) => {
    modules.set(k, m)
    return m
  })
/**
 * React.lazy factory that resolves synchronously once the chunk is in memory (a thenable whose
 * `then` calls back at once), so a screen rendered inside a view transition never suspends.
 */
const lazyRoute = (k: RouteKey) =>
  lazy(() => {
    const m = modules.get(k)
    return m ? ({ then: (res: (v: RouteModule) => void) => res(m) } as unknown as Promise<RouteModule>) : load(k)
  })

function routeKey(path: string): RouteKey | undefined {
  const p = path.split(/[?#]/)[0]
  if (p === '/' || p === '') return 'home'
  if (p.startsWith('/welcome')) return 'welcome'
  if (/^\/routines\/./.test(p)) return 'routineEditor'
  if (p.startsWith('/routines')) return 'routines'
  if (/^\/exercises\/./.test(p)) return 'exerciseDetail'
  if (p.startsWith('/exercises')) return 'exercises'
  if (p.startsWith('/workout')) return 'workout'
  if (p.startsWith('/summary') || p.startsWith('/history')) return 'summary'
  if (p.startsWith('/progress')) return 'progress'
  if (p.startsWith('/profile')) return 'profile'
  return undefined
}
// page transitions wait (briefly) for the target screen's code, so they capture it, not a spinner
setRoutePreloader((path) => {
  const k = routeKey(path)
  return k && !loaded.has(k) ? load(k) : undefined
})

const HomeScreen = lazyRoute('home')
const WelcomeScreen = lazyRoute('welcome')
const RoutinesScreen = lazyRoute('routines')
const RoutineEditorScreen = lazyRoute('routineEditor')
const ExerciseLibraryScreen = lazyRoute('exercises')
const ExerciseDetailScreen = lazyRoute('exerciseDetail')
const WorkoutScreen = lazyRoute('workout')
const SummaryScreen = lazyRoute('summary')
const ProgressScreen = lazyRoute('progress')
const ProfileScreen = lazyRoute('profile')

type IdleWindow = Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void }

/** Runs `cb` when the main thread is idle (falls back to a timeout). Returns a canceller. */
function whenIdle(cb: () => void, timeout = 3000): () => void {
  const w = window as IdleWindow
  if (w.requestIdleCallback) {
    const h = w.requestIdleCallback(cb, { timeout })
    return () => w.cancelIdleCallback?.(h)
  }
  const t = window.setTimeout(cb, 200)
  return () => window.clearTimeout(t)
}

/** Screens a person is likely to open next, most likely first. The rest load on demand (navigation waits for the chunk). */
function likelyNext(path: string): RouteKey[] {
  const k = routeKey(path)
  const tabs: RouteKey[] = ['home', 'routines', 'progress', 'profile']
  if (k === 'workout' || k === 'welcome') return ['home']
  if (k === 'home') return ['workout', 'routines', 'progress', 'profile']
  return ['home', 'workout', ...tabs.filter((t) => t !== k && t !== 'home')]
}

/**
 * Warms the likely next screens one by one, each in its own idle slice (module evaluation of a chunk is
 * 10–40 ms on a phone: never several in one task), a few seconds after the first paint. Skipped on
 * Data Saver / slow connections; the heavy assistant engine waits for the person to ask for it.
 */
function usePrefetchRoutes(enabled: boolean) {
  const [path] = useLocation()
  const firstPath = useRef(path)
  useEffect(() => {
    if (!enabled) return
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
    if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? '')) return
    const queue = likelyNext(firstPath.current).filter((k) => !loaded.has(k))
    let cancel: () => void = () => {}
    let stopped = false
    const next = () => {
      const k = queue.shift()
      if (stopped || !k) return
      const run = () => {
        if (!loaded.has(k)) load(k).catch(() => {})
        cancel = whenIdle(next)
      }
      run()
    }
    const t = window.setTimeout(() => {
      cancel = whenIdle(next, 4000)
    }, 2500)
    return () => {
      stopped = true
      window.clearTimeout(t)
      cancel()
    }
  }, [enabled])
}

/** Screens that take the whole viewport (no tab bar). */
const FULLSCREEN = [/^\/workout/, /^\/welcome/, /^\/summary/]

const THEME_DARK = '#141211'
const THEME_LIGHT = '#f5f0e8'

/** 'Modo ligero': one attribute that turns off animations, transitions and blur everywhere (see styles/perf.css). */
function useLiteAttr() {
  const lite = useApp((s) => s.settings.liteMode === true)
  useEffect(() => {
    const root = document.documentElement
    if (lite) root.setAttribute('data-lite', '1')
    else root.removeAttribute('data-lite')
    try {
      // also drop view transitions (see ui/motion.ts isSlowDevice)
      if (lite) localStorage.setItem('gf:vt-off', '1')
      else localStorage.removeItem('gf:vt-off')
    } catch {
      /* storage unavailable: the attribute alone already does the job */
    }
  }, [lite])
}

function useThemeAttr() {
  const theme = useApp((s) => s.settings.theme)
  const hydrated = useApp((s) => s.hydrated)
  useEffect(() => {
    // before hydration `theme` is the default: leave what theme-init.js set from the mirror
    if (!hydrated) return
    const root = document.documentElement
    root.setAttribute('data-theme', theme)
    // Keep the browser UI colour in step with an explicit choice; 'auto' restores the per-scheme metas.
    const dark = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][media*="dark"]')
    const light = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][media*="light"]')
    if (dark && light) {
      dark.content = theme === 'light' ? THEME_LIGHT : THEME_DARK
      light.content = theme === 'dark' ? THEME_DARK : THEME_LIGHT
    }
  }, [theme, hydrated])
}

function Splash() {
  return (
    <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center' }}>
      <Spinner />
    </div>
  )
}

export function App() {
  const hydrated = useApp((s) => s.hydrated)
  const onboarded = useApp((s) => s.profile.onboarded)
  const [path] = useLocation()
  useThemeAttr()
  useLiteAttr()
  usePrefetchRoutes(hydrated)

  if (!hydrated) return <Splash />

  const fullscreen = FULLSCREEN.some((r) => r.test(path))

  return (
    <Router aroundNav={aroundNav}>
      <div className="aurora" aria-hidden="true">
        <i />
        <b />
      </div>
      <div className="app-frame">
        <Suspense fallback={<Splash />}>
          <Switch>
            {/* Returning users never see onboarding again. */}
            <Route path="/welcome">{onboarded ? <Redirect to="/" replace /> : <WelcomeScreen />}</Route>
            <Route path="/">{onboarded ? <HomeScreen /> : <Redirect to="/welcome" replace />}</Route>
            <Route path="/routines" component={RoutinesScreen} />
            <Route path="/routines/:id" component={RoutineEditorScreen} />
            <Route path="/exercises" component={ExerciseLibraryScreen} />
            <Route path="/exercises/:id" component={ExerciseDetailScreen} />
            <Route path="/workout" component={WorkoutScreen} />
            <Route path="/summary/:id" component={SummaryScreen} />
            <Route path="/history/:id" component={SummaryScreen} />
            <Route path="/progress" component={ProgressScreen} />
            <Route path="/profile" component={ProfileScreen} />
            <Route>
              <Redirect to="/" replace />
            </Route>
          </Switch>
        </Suspense>
      </div>
      {!fullscreen && <ActiveWorkoutPill />}
      {!fullscreen && <TabBar />}
      <AssistantHost />
      <Toaster />
    </Router>
  )
}
