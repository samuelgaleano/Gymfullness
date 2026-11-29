import { Suspense, lazy, useEffect } from 'react'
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

function usePrefetchRoutes(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
    const run = () => {
      for (const k of Object.keys(routes) as RouteKey[]) if (!loaded.has(k)) load(k).catch(() => {})
      // the agent (assistant, Home composer, voice in the workout) is loaded on demand; warm it once the routes are in
      void import('@/lib/agent').catch(() => {})
    }
    // after first paint and load, never competing with it
    const t = window.setTimeout(() => (w.requestIdleCallback ? w.requestIdleCallback(run, { timeout: 1500 }) : run()), 1200)
    return () => window.clearTimeout(t)
  }, [enabled])
}

/** Screens that take the whole viewport (no tab bar). */
const FULLSCREEN = [/^\/workout/, /^\/welcome/, /^\/summary/]

function useThemeAttr() {
  const theme = useApp((s) => s.settings.theme)
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'auto') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', theme)
  }, [theme])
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
