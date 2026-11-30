/**
 * Storage for zustand `persist` that keeps writes cheap and never loses an in-progress set.
 *
 * Problem: the whole app state lives in ONE IndexedDB record (a year of history is ~800 KB of JSON) and
 * the stock `createJSONStorage` re-serialises and rewrites it on EVERY store update (a logged set is 2–3
 * updates → ~2.4 MB written per set on a phone, which stalls the UI).
 *
 * Design:
 * - Updates only remember the latest snapshot; JSON is built at write time, not per update.
 * - Updates that only touch the `journal.field` (the active workout: logging a set, the rest timer)
 *   write that small field to a journal record (a few KB) after `journal.delayMs`; the big record is not
 *   rewritten for them. Any other change (finishing a workout, editing a routine…) writes
 *   the big record after a short quiet period (`delayMs`, at most `maxWaitMs` under a continuous burst).
 * - Every record carries the time of the snapshot it holds. On load the journal field replaces the one in
 *   the big record only if it is newer, so a stale journal can never resurrect a finished workout.
 * - Page lifecycle (`visibilitychange` → hidden, `pagehide`, `freeze`) flushes: the journal always, the
 *   big record whenever it is dirty for a non-journal reason. The `gf:flush-persist` window event writes
 *   everything now (tests, crash screen); `gf:discard-persist` drops pending writes (crash-screen reset).
 */
import type { PersistStorage, StorageValue } from 'zustand/middleware'

/** Minimal string storage (what idb-keyval / localStorage offer). */
export interface RawStorage {
  getItem: (name: string) => string | null | PromiseLike<string | null>
  setItem: (name: string, value: string) => unknown | Promise<unknown>
  removeItem: (name: string) => unknown | Promise<unknown>
}

export interface JournalOptions {
  /** IndexedDB key of the small record. */
  key: string
  /** Top-level state field it protects (e.g. `activeSession`). */
  field: string
  /** Quiet period before the small record is written. */
  delayMs?: number
}

export interface CoalescingOptions {
  /** Quiet period after the last update before writing the big record. */
  delayMs?: number
  /** A continuous burst of updates still writes the big record at least this often. */
  maxWaitMs?: number
  journal?: JournalOptions
}

export interface CoalescingStorage<S> extends PersistStorage<S> {
  /** Writes everything pending right now. Resolves when the underlying writes settled. */
  flush: () => Promise<void>
  /** True while any update waits to be written. */
  hasPending: () => boolean
  /** Detaches the page-lifecycle listeners (tests). */
  dispose: () => void
}

export const FLUSH_EVENT = 'gf:flush-persist'
/** Drops the pending writes without saving them (used right before wiping the stored data). */
export const DISCARD_EVENT = 'gf:discard-persist'

interface Snapshot<S> {
  value: StorageValue<S>
  at: number
}
interface JournalRecord {
  at: number
  value: unknown
}

export function createCoalescingStorage<S extends object>(raw: () => RawStorage, options: CoalescingOptions = {}): CoalescingStorage<S> {
  const delayMs = options.delayMs ?? 300
  const maxWaitMs = options.maxWaitMs ?? 1500
  const journal = options.journal
  const journalDelayMs = journal?.delayMs ?? 150

  /** Latest snapshot per record name that still has to reach the big record. */
  const pendingFull = new Map<string, Snapshot<S>>()
  /** Latest journal field per record name that still has to reach the small record. */
  const pendingJournal = new Map<string, JournalRecord>()
  /** Names whose big record is dirty because of a change outside the journal field. */
  const heavy = new Set<string>()
  const lastState = new Map<string, S>()
  /** After a load, the first update is the app's own "hydrated" echo, not a user change. */
  const armed = new Set<string>()

  let fullTimer: ReturnType<typeof setTimeout> | undefined
  let journalTimer: ReturnType<typeof setTimeout> | undefined
  let firstHeavyAt = 0
  /** Serialises writes so an older snapshot can never land after a newer one. */
  let chain: Promise<void> = Promise.resolve()

  const enqueue = (job: () => Promise<void>): Promise<void> => {
    chain = chain.then(job)
    return chain
  }

  const writeFull = (): Promise<void> => {
    if (fullTimer !== undefined) clearTimeout(fullTimer)
    fullTimer = undefined
    firstHeavyAt = 0
    if (pendingFull.size === 0) return chain
    const batch = [...pendingFull]
    pendingFull.clear()
    heavy.clear()
    const store = raw()
    return enqueue(async () => {
      for (const [name, snap] of batch) {
        try {
          await store.setItem(name, JSON.stringify({ ...snap.value, savedAt: snap.at }))
        } catch (e) {
          console.warn('[persist] write failed:', e)
        }
      }
    })
  }

  const writeJournal = (): Promise<void> => {
    if (journalTimer !== undefined) clearTimeout(journalTimer)
    journalTimer = undefined
    if (!journal || pendingJournal.size === 0) return chain
    const batch = [...pendingJournal]
    pendingJournal.clear()
    const store = raw()
    return enqueue(async () => {
      for (const [name, rec] of batch) {
        try {
          await store.setItem(`${name}:${journal.key}`, JSON.stringify(rec))
        } catch (e) {
          console.warn('[persist] journal write failed:', e)
        }
      }
    })
  }

  /** Arms the big-record write for a change outside the journal field. */
  const scheduleFull = () => {
    const now = Date.now()
    if (fullTimer !== undefined) clearTimeout(fullTimer)
    const due = Math.min(now + delayMs, firstHeavyAt + maxWaitMs)
    fullTimer = setTimeout(() => void writeFull(), Math.max(0, due - now))
  }

  const scheduleJournal = () => {
    if (journalTimer !== undefined) return // trailing edge of the first update: bursts coalesce
    journalTimer = setTimeout(() => void writeJournal(), journalDelayMs)
  }

  /** True when every key except `field` is the very same reference (zustand updates immutably). */
  const sameExcept = (a: S, b: S, field: string): boolean => {
    const ka = Object.keys(a)
    const kb = Object.keys(b)
    if (ka.length !== kb.length) return false
    for (const k of ka) {
      if (k === field) continue
      if (!Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false
    }
    return true
  }

  /** Lifecycle flush: the journal always; the big record only when something other than the journal field is pending. */
  const flushOnHide = (): Promise<void> => {
    void writeJournal()
    if (heavy.size > 0 || !journal) return writeFull()
    return chain
  }
  const flushAll = (): Promise<void> => {
    void writeJournal()
    return writeFull()
  }

  const onHidden = () => {
    if (typeof document === 'undefined' || document.visibilityState === 'hidden') void flushOnHide()
  }
  const onPageHide = () => void flushOnHide()
  const onFlushEvent = () => void flushAll()
  const onDiscard = () => {
    pendingFull.clear()
    pendingJournal.clear()
    heavy.clear()
    if (fullTimer !== undefined) clearTimeout(fullTimer)
    if (journalTimer !== undefined) clearTimeout(journalTimer)
    fullTimer = journalTimer = undefined
    firstHeavyAt = 0
  }
  const targets: { t: EventTarget; ev: string; fn: () => void }[] = []
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    targets.push(
      { t: document, ev: 'visibilitychange', fn: onHidden },
      { t: window, ev: 'pagehide', fn: onPageHide },
      { t: window, ev: 'freeze', fn: onPageHide },
      { t: window, ev: FLUSH_EVENT, fn: onFlushEvent },
      { t: window, ev: DISCARD_EVENT, fn: onDiscard },
    )
    for (const { t, ev, fn } of targets) t.addEventListener(ev, fn)
  }

  return {
    getItem: async (name) => {
      const p = pendingFull.get(name)
      if (p) return p.value
      await chain
      const store = raw()
      const str = await store.getItem(name)
      armed.add(name)
      if (str === null) return null
      const rec = JSON.parse(str) as StorageValue<S> & { savedAt?: number }
      if (journal && rec && typeof rec === 'object' && rec.state && typeof rec.state === 'object') {
        try {
          const js = await store.getItem(`${name}:${journal.key}`)
          const j = js ? (JSON.parse(js) as JournalRecord) : null
          if (j && typeof j.at === 'number' && j.at > (rec.savedAt ?? 0)) (rec.state as Record<string, unknown>)[journal.field] = j.value
        } catch {
          /* a damaged journal is ignored: the big record is still consistent */
        }
      }
      return { state: rec.state, version: rec.version }
    },
    setItem: (name, value) => {
      if (armed.delete(name)) {
        lastState.set(name, value.state)
        return
      }
      const at = Date.now()
      const prev = lastState.get(name)
      lastState.set(name, value.state)
      pendingFull.set(name, { value, at })
      if (journal && prev && sameExcept(prev, value.state, journal.field)) {
        // the journal is authoritative for this field until the next big write: no timer for the big record
        pendingJournal.set(name, { at, value: (value.state as Record<string, unknown>)[journal.field] })
        scheduleJournal()
      } else {
        if (heavy.size === 0) firstHeavyAt = at
        heavy.add(name)
        scheduleFull()
      }
    },
    removeItem: async (name) => {
      pendingFull.delete(name)
      pendingJournal.delete(name)
      heavy.delete(name)
      lastState.delete(name)
      await chain
      const store = raw()
      await store.removeItem(name)
      if (journal) await store.removeItem(`${name}:${journal.key}`)
    },
    flush: flushAll,
    hasPending: () => pendingFull.size > 0 || pendingJournal.size > 0,
    dispose: () => {
      for (const { t, ev, fn } of targets) t.removeEventListener(ev, fn)
      targets.length = 0
      onDiscard()
    },
  }
}
