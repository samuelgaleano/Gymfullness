/**
 * Central app store (local-first). Persisted to IndexedDB via idb-keyval.
 * Screens read state with selectors: `useApp((s) => s.sessions)`.
 * All mutations go through the actions below so `updatedAt` stays correct for sync.
 * Workout logic lives in lib/workout/engine.ts (pure) — actions just apply it.
 */
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { persist, type StateStorage } from 'zustand/middleware'
import { createCoalescingStorage } from '@/lib/persist'
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval'
import type {
  BodyLog,
  Exercise,
  ID,
  LogSetInput,
  LogSetResult,
  Plan,
  Profile,
  Routine,
  SetLog,
  Settings,
  UserData,
  WorkoutSession,
} from '@/lib/types'
import { uid } from '@/lib/id'
import { sanitizeActiveSession } from './sanitize'
import { validateImport } from '@/screens/profile/importValidate'
import * as engine from '@/lib/workout/engine'
import { EXERCISES } from '@/data/exercises'

const idbStorage: StateStorage = {
  getItem: async (name) => (await idbGet<string>(name)) ?? null,
  setItem: async (name, value) => {
    await idbSet(name, value)
  },
  removeItem: async (name) => {
    await idbDel(name)
  },
}

/** Memory fallback when IndexedDB is unavailable (private mode on some browsers). */
const memory = new Map<string, string>()
const memoryStorage: StateStorage = {
  getItem: (n) => memory.get(n) ?? null,
  setItem: (n, v) => void memory.set(n, v),
  removeItem: (n) => void memory.delete(n),
}

function pickStorage(): StateStorage {
  try {
    if (typeof indexedDB !== 'undefined') return idbStorage
  } catch {
    /* ignore */
  }
  return memoryStorage
}

/** One coalescing writer for the whole app (see lib/persist.ts: bursts become a single write; flushes on hide). */
export const appStorage = createCoalescingStorage<Partial<AppState>>(pickStorage, {
  // the big record now only changes on rare actions (finish a workout, routines, settings, body logs): keep its
  // loss window short. The hot path (sets, rest timer) goes through the small journal below.
  delayMs: 60,
  maxWaitMs: 400,
  // logging sets / the rest timer only touch the active workout: that small record is written promptly,
  // the big one (all history) is only rewritten on any other change (or an explicit flush)
  journal: { key: 'active', field: 'activeSession', delayMs: 100 },
})

function detectSpeechLang(): string {
  const l = typeof navigator !== 'undefined' ? navigator.language : 'es-ES'
  return l?.toLowerCase().startsWith('es') ? l : 'es-ES'
}

export const defaultSettings = (): Settings => ({
  unit: 'kg',
  defaultRestSec: 90,
  autoStartRest: true,
  voiceAnnouncements: true,
  sounds: true,
  vibration: true,
  keepAwake: true,
  countdownBeeps: true,
  speechLang: detectSpeechLang(),
  theme: 'light',
  updatedAt: 0,
})

export const defaultProfile = (): Profile => ({ onboarded: false, updatedAt: 0 })

export interface AppState {
  hydrated: boolean
  profile: Profile
  settings: Settings
  plan: Plan | null
  routines: Routine[] // includes tombstones (deleted: true) — use selectors below
  sessions: WorkoutSession[] // completed sessions (endedAt set), includes tombstones
  bodyLogs: BodyLog[] // includes tombstones
  customExercises: Exercise[]
  activeSession: WorkoutSession | null // in-progress workout, survives reloads

  // profile / settings / plan
  updateProfile: (patch: Partial<Profile>) => void
  updateSettings: (patch: Partial<Settings>) => void
  setPlan: (plan: Plan | null, routines?: Routine[]) => void

  // routines
  upsertRoutine: (routine: Routine) => void
  deleteRoutine: (id: ID) => void

  // custom exercises
  upsertCustomExercise: (ex: Exercise) => void
  deleteCustomExercise: (id: string) => void

  // body
  upsertBodyLog: (log: Omit<BodyLog, 'id' | 'updatedAt'> & { id?: ID }) => void
  deleteBodyLog: (id: ID) => void

  // history
  updateSession: (id: ID, patch: Partial<WorkoutSession>) => void
  deleteSession: (id: ID) => void

  // active workout
  startWorkout: (routineId: ID | null) => WorkoutSession
  logSet: (input: LogSetInput) => LogSetResult | null
  undoLastSet: () => void
  updateActiveSet: (exIndex: number, setIndex: number, patch: Partial<SetLog>) => void
  addSet: (exIndex: number) => void
  removeSet: (exIndex: number, setIndex: number) => void
  skipExercise: (exIndex: number) => void
  swapExercise: (exIndex: number, newExerciseId: string) => void
  addExercise: (exerciseId: string) => void
  moveExercise: (from: number, to: number) => void
  setCursor: (exIndex: number, setIndex?: number) => void
  startRest: (sec: number) => void
  adjustRest: (deltaSec: number) => void
  endRest: () => void
  patchActive: (patch: Partial<WorkoutSession>) => void
  finishWorkout: () => WorkoutSession | null
  discardWorkout: () => void

  // data
  exportData: () => UserData
  importData: (data: UserData, mode: 'replace' | 'merge') => void
  resetAll: () => void
}

const now = () => Date.now()

/** Exercise lookup: built-ins + user custom. Use `useApp.getState()` outside React. */
export function getExercise(id: string): Exercise | undefined {
  return EXERCISE_INDEX().get(id) ?? useApp.getState().customExercises.find((e) => e.id === id)
}
let _index: Map<string, Exercise> | null = null
function EXERCISE_INDEX(): Map<string, Exercise> {
  if (!_index || _index.size !== EXERCISES.length) _index = new Map(EXERCISES.map((e) => [e.id, e]))
  return _index
}
export function allExercises(): Exercise[] {
  return [...EXERCISES, ...useApp.getState().customExercises]
}

function upsertById<T extends { id: ID }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id)
  if (i === -1) return [...list, item]
  const copy = list.slice()
  copy[i] = item
  return copy
}

export const useApp = create<AppState>()(
  persist(
    (set, get) => {
      /** Apply an engine transform to the active session. */
      const mutateActive = (fn: (s: WorkoutSession) => WorkoutSession) => {
        const s = get().activeSession
        if (!s) return
        set({ activeSession: { ...fn(s), updatedAt: now() } })
      }
      const history = () => get().sessions.filter((s) => !s.deleted)

      return {
        hydrated: false,
        profile: defaultProfile(),
        settings: defaultSettings(),
        plan: null,
        routines: [],
        sessions: [],
        bodyLogs: [],
        customExercises: [],
        activeSession: null,

        updateProfile: (patch) => set((st) => ({ profile: { ...st.profile, ...patch, updatedAt: now() } })),
        updateSettings: (patch) => set((st) => ({ settings: { ...st.settings, ...patch, updatedAt: now() } })),
        setPlan: (plan, routines) =>
          set((st) => {
            let list = st.routines
            if (routines) for (const r of routines) list = upsertById(list, { ...r, updatedAt: now() })
            return { plan: plan ? { ...plan, updatedAt: now() } : null, routines: list }
          }),

        upsertRoutine: (routine) => set((st) => ({ routines: upsertById(st.routines, { ...routine, updatedAt: now() }) })),
        deleteRoutine: (id) =>
          set((st) => ({
            routines: st.routines.map((r) => (r.id === id ? { ...r, deleted: true, updatedAt: now() } : r)),
            plan: st.plan ? { ...st.plan, routineIds: st.plan.routineIds.filter((x) => x !== id), updatedAt: now() } : null,
          })),

        deleteCustomExercise: (id) => set((st) => ({ customExercises: st.customExercises.filter((e) => e.id !== id) })),
        upsertCustomExercise: (ex) => set((st) => ({ customExercises: upsertById(st.customExercises, { ...ex, custom: true }) })),

        upsertBodyLog: (log) =>
          set((st) => {
            // one log per date: merge into existing non-deleted log of the same date
            const existing = log.id
              ? st.bodyLogs.find((b) => b.id === log.id)
              : st.bodyLogs.find((b) => b.date === log.date && !b.deleted)
            const merged: BodyLog = {
              ...(existing ?? {}),
              ...log,
              id: existing?.id ?? log.id ?? uid('b_'),
              updatedAt: now(),
            } as BodyLog
            return { bodyLogs: upsertById(st.bodyLogs, merged) }
          }),
        deleteBodyLog: (id) =>
          set((st) => ({ bodyLogs: st.bodyLogs.map((b) => (b.id === id ? { ...b, deleted: true, updatedAt: now() } : b)) })),

        updateSession: (id, patch) =>
          set((st) => ({ sessions: st.sessions.map((s) => (s.id === id ? { ...s, ...patch, updatedAt: now() } : s)) })),
        deleteSession: (id) =>
          set((st) => ({ sessions: st.sessions.map((s) => (s.id === id ? { ...s, deleted: true, updatedAt: now() } : s)) })),

        startWorkout: (routineId) => {
          const st = get()
          const routine = routineId ? st.routines.find((r) => r.id === routineId && !r.deleted) ?? null : null
          const session = engine.createSession(routine, getExercise, history(), st.settings.unit)
          set({ activeSession: session })
          return session
        },
        logSet: (input) => {
          const s = get().activeSession
          if (!s) return null
          const res = engine.logSet(s, input, history())
          set({ activeSession: { ...res.session, updatedAt: now() } })
          return res
        },
        undoLastSet: () => mutateActive((s) => engine.undoLastSet(s)),
        updateActiveSet: (e, i, patch) => mutateActive((s) => engine.updateSet(s, e, i, patch, history())),
        addSet: (e) => mutateActive((s) => engine.addSet(s, e)),
        removeSet: (e, i) => mutateActive((s) => engine.removeSet(s, e, i)),
        skipExercise: (e) => mutateActive((s) => engine.skipExercise(s, e)),
        swapExercise: (e, id) => mutateActive((s) => engine.swapExercise(s, e, id, getExercise, history())),
        addExercise: (id) =>
          mutateActive((s) => engine.addExercise(s, id, getExercise, history(), get().settings.defaultRestSec)),
        moveExercise: (from, to) => mutateActive((s) => engine.moveExercise(s, from, to)),
        setCursor: (e, i) => mutateActive((s) => engine.setCursor(s, e, i)),
        startRest: (sec) => mutateActive((s) => engine.startRest(s, sec)),
        adjustRest: (d) => mutateActive((s) => engine.adjustRest(s, d)),
        endRest: () => mutateActive((s) => engine.endRest(s)),
        patchActive: (patch) => mutateActive((s) => ({ ...s, ...patch })),
        finishWorkout: () => {
          const s = get().activeSession
          if (!s) return null
          const done = { ...engine.finishSession(s), updatedAt: now() }
          const hasWork = done.exercises.some((e) => e.sets.some((x) => x.done))
          set((st) => ({ activeSession: null, sessions: hasWork ? [...st.sessions, done] : st.sessions }))
          // a finished workout is the one thing that must never be lost: write it right now, not after the debounce
          if (hasWork && typeof window !== 'undefined') window.dispatchEvent(new Event('gf:flush-persist'))
          return hasWork ? done : null
        },
        discardWorkout: () => set({ activeSession: null }),

        exportData: () => {
          const st = get()
          return {
            version: 1,
            profile: st.profile,
            settings: st.settings,
            plan: st.plan,
            routines: st.routines,
            sessions: st.sessions,
            bodyLogs: st.bodyLogs,
            customExercises: st.customExercises,
          }
        },
        importData: (data, mode) =>
          set((st) => {
            if (mode === 'replace') {
              return {
                profile: data.profile ?? st.profile,
                settings: { ...defaultSettings(), ...data.settings },
                plan: data.plan ?? null,
                routines: data.routines ?? [],
                sessions: data.sessions ?? [],
                bodyLogs: data.bodyLogs ?? [],
                customExercises: data.customExercises ?? [],
              }
            }
            const merge = <T extends { id: ID; updatedAt?: number }>(a: T[], b: T[] = []) => {
              const map = new Map(a.map((x) => [x.id, x]))
              for (const x of b) {
                const cur = map.get(x.id)
                if (!cur || (x.updatedAt ?? 0) > (cur.updatedAt ?? 0)) map.set(x.id, x)
              }
              return [...map.values()]
            }
            return {
              profile: (data.profile?.updatedAt ?? 0) > st.profile.updatedAt ? data.profile : st.profile,
              settings: (data.settings?.updatedAt ?? 0) > st.settings.updatedAt ? { ...st.settings, ...data.settings } : st.settings,
              plan: (data.plan?.updatedAt ?? 0) > (st.plan?.updatedAt ?? 0) ? data.plan : st.plan,
              routines: merge(st.routines, data.routines),
              sessions: merge(st.sessions, data.sessions),
              bodyLogs: merge(st.bodyLogs, data.bodyLogs),
              customExercises: merge(st.customExercises as (Exercise & { updatedAt?: number })[], data.customExercises),
            }
          }),
        resetAll: () =>
          set({
            profile: defaultProfile(),
            settings: defaultSettings(),
            plan: null,
            routines: [],
            sessions: [],
            bodyLogs: [],
            customExercises: [],
            activeSession: null,
          }),
      }
    },
    {
      name: 'gymfullness:v1',
      // v2: the default theme is now 'light'. Additive: a stored legacy 'auto' becomes 'light' once;
      // users can pick Auto again from Perfil and it then sticks.
      version: 2,
      migrate: (persisted, version) => {
        if (version < 2 && persisted && typeof persisted === 'object') {
          const p = persisted as { settings?: { theme?: string; updatedAt?: number } }
          if (p.settings && typeof p.settings === 'object' && (p.settings.theme === 'auto' || p.settings.theme === undefined)) {
            // bump updatedAt so the migrated value beats a stale cloud copy that still says 'auto'
            p.settings = { ...p.settings, theme: 'light', updatedAt: Date.now() } as typeof p.settings
          }
        }
        return persisted as AppState
      },
      storage: appStorage,
      partialize: (s) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { hydrated, ...rest } = s
        return Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v !== 'function')) as Partial<AppState>
      },
      merge: (persisted, current) => {
        if (!persisted || typeof persisted !== 'object' || Array.isArray(persisted)) return current
        const p = persisted as Partial<AppState>
        // Validate collections with the same tolerant validator used for backups: bad items are dropped.
        const checked = validateImport({ version: 1, ...p }, current.settings)
        const base = checked.ok ? checked.data : null
        return {
          ...current,
          ...(base
            ? {
                // validateImport forces onboarded:true (right for backups); here keep what was really stored
                profile: { ...base.profile, onboarded: (p.profile as Profile | undefined)?.onboarded === true },
                settings: base.settings,
                plan: base.plan,
                routines: base.routines,
                sessions: base.sessions,
                bodyLogs: base.bodyLogs,
                customExercises: base.customExercises,
              }
            : {}),
          activeSession: sanitizeActiveSession(p.activeSession),
        }
      },
      onRehydrateStorage: () => (state, error) => {
        if (error) console.warn('[store] rehydrate failed, starting clean:', error)
        // `useApp` may not be assigned yet when storage is synchronous (memory fallback): defer.
        queueMicrotask(() => useApp.setState({ hydrated: true }))
        void state
      },
    },
  ),
)

/** Synchronous mirror of the theme for public/theme-init.js (the real state lives in IndexedDB, unreadable before first paint). */
export const THEME_MIRROR_KEY = 'gf:theme'
let mirroredTheme: string | undefined
useApp.subscribe((s) => {
  if (!s.hydrated || s.settings.theme === mirroredTheme) return
  mirroredTheme = s.settings.theme
  try {
    localStorage.setItem(THEME_MIRROR_KEY, mirroredTheme)
  } catch {
    /* storage blocked: the theme just applies after hydration */
  }
})

/* ---------------- selectors ----------------
 * IMPORTANT (zustand v5): a selector that returns a NEW array/object every call
 * causes an infinite render loop. Use these hooks (they wrap useShallow) instead of
 * `useApp((s) => s.routines.filter(...))`.
 */

/** Memoises a selector on the identity of one input array: unrelated store updates (a rest ticking, a set logged) skip the filter+sort. */
function memoOnArray<T, R>(pick: (s: AppState) => T[], compute: (items: T[]) => R[]): (s: AppState) => R[] {
  let lastIn: T[] | undefined
  let lastOut: R[] = []
  return (s) => {
    const input = pick(s)
    if (input !== lastIn) {
      lastIn = input
      lastOut = compute(input)
    }
    return lastOut
  }
}

export const selectRoutines = memoOnArray<Routine, Routine>(
  (s) => s.routines,
  (r) => r.filter((x) => !x.deleted),
)
/** Completed, non-deleted sessions, oldest → newest. */
export const selectSessions = memoOnArray<WorkoutSession, WorkoutSession>(
  (s) => s.sessions,
  (all) => all.filter((x) => !x.deleted && x.endedAt).sort((a, b) => a.startedAt - b.startedAt),
)
export const selectBodyLogs = memoOnArray<BodyLog, BodyLog>(
  (s) => s.bodyLogs,
  (all) => all.filter((b) => !b.deleted).sort((a, b) => a.date.localeCompare(b.date)),
)

export const useRoutines = () => useApp(useShallow(selectRoutines))
export const useSessions = () => useApp(useShallow(selectSessions))
export const useBodyLogs = () => useApp(useShallow(selectBodyLogs))
