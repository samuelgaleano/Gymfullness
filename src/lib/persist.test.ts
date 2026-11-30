import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCoalescingStorage, DISCARD_EVENT, FLUSH_EVENT, type CoalescingStorage, type RawStorage } from './persist'

function fakeRaw() {
  const data = new Map<string, string>()
  const writes: { name: string; value: string }[] = []
  const raw: RawStorage = {
    getItem: (n) => data.get(n) ?? null,
    setItem: async (n, v) => {
      writes.push({ name: n, value: v })
      data.set(n, v)
    },
    removeItem: (n) => void data.delete(n),
  }
  return { raw, data, writes }
}

const v = (n: number) => ({ state: { n }, version: 1 })

describe('coalescing persist storage', () => {
  let store: CoalescingStorage<{ n: number }> | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    store?.dispose()
    store = undefined
    vi.useRealTimers()
  })

  it('turns a burst of updates into one write of the latest value', async () => {
    const f = fakeRaw()
    store = createCoalescingStorage<{ n: number }>(() => f.raw, { delayMs: 300, maxWaitMs: 1500 })
    for (let i = 1; i <= 10; i++) {
      store.setItem('k', v(i))
      await vi.advanceTimersByTimeAsync(50)
    }
    expect(f.writes).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(400)
    expect(f.writes).toHaveLength(1)
    expect(JSON.parse(f.writes[0].value)).toMatchObject(v(10))
  })

  it('serialises at write time, not per update', async () => {
    const f = fakeRaw()
    store = createCoalescingStorage<{ n: number }>(() => f.raw)
    const spy = vi.spyOn(JSON, 'stringify')
    for (let i = 0; i < 20; i++) store.setItem('k', v(i))
    expect(spy).not.toHaveBeenCalled()
    await store.flush()
    expect(spy).toHaveBeenCalledTimes(1)
    spy.mockRestore()
  })

  it('a continuous burst still writes at least every maxWaitMs', async () => {
    const f = fakeRaw()
    store = createCoalescingStorage<{ n: number }>(() => f.raw, { delayMs: 300, maxWaitMs: 1000 })
    for (let i = 0; i < 30; i++) {
      store.setItem('k', v(i))
      await vi.advanceTimersByTimeAsync(100) // never quiet for 300 ms
    }
    expect(f.writes.length).toBeGreaterThanOrEqual(2)
    expect(f.writes.length).toBeLessThanOrEqual(4)
  })

  it('flushes on pagehide without waiting for the timer (no data loss)', async () => {
    const f = fakeRaw()
    store = createCoalescingStorage<{ n: number }>(() => f.raw)
    store.setItem('k', v(7))
    window.dispatchEvent(new Event('pagehide'))
    await vi.advanceTimersByTimeAsync(0)
    expect(JSON.parse(f.data.get('k')!)).toMatchObject(v(7))
    expect(store.hasPending()).toBe(false)
  })

  it('flushes when the page becomes hidden, not when it becomes visible', async () => {
    const f = fakeRaw()
    store = createCoalescingStorage<{ n: number }>(() => f.raw)
    const vis = vi.spyOn(document, 'visibilityState', 'get')
    store.setItem('k', v(1))
    vis.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(f.writes).toHaveLength(0)
    vis.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(JSON.parse(f.data.get('k')!)).toMatchObject(v(1))
    vis.mockRestore()
  })

  it('flushes on the explicit flush event', async () => {
    const f = fakeRaw()
    store = createCoalescingStorage<{ n: number }>(() => f.raw)
    store.setItem('k', v(3))
    window.dispatchEvent(new Event(FLUSH_EVENT))
    await vi.advanceTimersByTimeAsync(0)
    expect(JSON.parse(f.data.get('k')!)).toMatchObject(v(3))
  })

  it('getItem sees a pending value before it is written', async () => {
    const f = fakeRaw()
    store = createCoalescingStorage<{ n: number }>(() => f.raw)
    f.data.set('k', JSON.stringify(v(1)))
    store.setItem('k', v(2))
    expect(await store.getItem('k')).toEqual(v(2))
    await store.flush()
    expect(await store.getItem('k')).toEqual(v(2))
    expect(await store.getItem('missing')).toBeNull()
  })

  it('the discard event drops the pending write and removeItem wins over it', async () => {
    const f = fakeRaw()
    store = createCoalescingStorage<{ n: number }>(() => f.raw)
    store.setItem('k', v(1))
    window.dispatchEvent(new Event(DISCARD_EVENT))
    window.dispatchEvent(new Event('pagehide'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(f.writes).toHaveLength(0)
    store.setItem('k', v(2))
    await store.removeItem('k')
    await vi.advanceTimersByTimeAsync(1000)
    expect(f.writes).toHaveLength(0)
  })

  it('writes stay ordered: an older snapshot never lands after a newer one', async () => {
    const order: number[] = []
    let slow = true
    const raw: RawStorage = {
      getItem: () => null,
      setItem: async (_n, val) => {
        if (slow) {
          slow = false
          await new Promise((r) => setTimeout(r, 500))
        }
        order.push(JSON.parse(val).state.n)
      },
      removeItem: () => {},
    }
    store = createCoalescingStorage<{ n: number }>(() => raw)
    store.setItem('k', v(1))
    const first = store.flush()
    store.setItem('k', v(2))
    const second = store.flush()
    await vi.advanceTimersByTimeAsync(600)
    await Promise.all([first, second])
    expect(order).toEqual([1, 2])
  })

  it('a failing write is reported, not thrown, and later writes still happen', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let fail = true
    const raw: RawStorage = {
      getItem: () => null,
      setItem: async () => {
        if (fail) {
          fail = false
          throw new Error('quota')
        }
      },
      removeItem: () => {},
    }
    store = createCoalescingStorage<{ n: number }>(() => raw)
    store.setItem('k', v(1))
    await store.flush()
    expect(warn).toHaveBeenCalled()
    store.setItem('k', v(2))
    await expect(store.flush()).resolves.toBeUndefined()
    warn.mockRestore()
  })

  describe('journal (active workout) path', () => {
    type St = { history: number[]; active: { sets: number } | null }
    const J = { key: 'active', field: 'active', delayMs: 150 }
    const big = [1, 2, 3]
    const val = (active: St['active'], history = big) => ({ state: { history, active } as St, version: 1 })
    let t: CoalescingStorage<St>
    afterEach(() => t?.dispose())

    it('active-only updates write the small record promptly and the big one not at all (until flushed)', async () => {
      const f = fakeRaw()
      t = createCoalescingStorage<St>(() => f.raw, { journal: J })
      await t.getItem('k') // arms the baseline
      t.setItem('k', val(null)) // hydration echo: not written
      await vi.advanceTimersByTimeAsync(1000)
      expect(f.writes).toHaveLength(0)
      t.setItem('k', val({ sets: 1 }))
      t.setItem('k', val({ sets: 2 }))
      await vi.advanceTimersByTimeAsync(200)
      expect(f.writes.map((w) => w.name)).toEqual(['k:active'])
      expect(JSON.parse(f.writes[0].value).value).toEqual({ sets: 2 })
      expect(f.writes[0].value.length).toBeLessThan(100)
      await vi.advanceTimersByTimeAsync(600_000)
      expect(f.writes.map((w) => w.name)).toEqual(['k:active']) // big record untouched, however long the workout
      window.dispatchEvent(new Event(FLUSH_EVENT)) // explicit flush writes everything
      await vi.advanceTimersByTimeAsync(0)
      expect(f.writes.map((w) => w.name)).toEqual(['k:active', 'k'])
      expect(JSON.parse(f.data.get('k')!).state.active).toEqual({ sets: 2 })
    })

    it('hiding the page writes only the journal when nothing else changed, the big record when something did', async () => {
      const f = fakeRaw()
      t = createCoalescingStorage<St>(() => f.raw, { journal: J })
      await t.getItem('k')
      t.setItem('k', val(null))
      t.setItem('k', val({ sets: 1 }))
      window.dispatchEvent(new Event('pagehide'))
      await vi.advanceTimersByTimeAsync(0)
      expect(f.writes.map((w) => w.name)).toEqual(['k:active'])
      t.setItem('k', val(null, [1, 2, 3, 4])) // e.g. a finished workout joins the history
      window.dispatchEvent(new Event('pagehide'))
      await vi.advanceTimersByTimeAsync(0)
      expect(f.writes.map((w) => w.name)).toEqual(['k:active', 'k'])
      expect(JSON.parse(f.data.get('k')!).state.history).toEqual([1, 2, 3, 4])
    })

    it('a non-journal change writes the big record after the short quiet period', async () => {
      const f = fakeRaw()
      t = createCoalescingStorage<St>(() => f.raw, { journal: J, delayMs: 300 })
      await t.getItem('k')
      t.setItem('k', val(null))
      t.setItem('k', val(null, [9]))
      await vi.advanceTimersByTimeAsync(400)
      expect(f.writes.map((w) => w.name)).toEqual(['k'])
    })

    it('on load a newer journal restores the active workout; an older one is ignored', async () => {
      const f = fakeRaw()
      f.data.set('k', JSON.stringify({ state: { history: [1], active: { sets: 1 } }, version: 1, savedAt: 1000 }))
      f.data.set('k:active', JSON.stringify({ at: 2000, value: { sets: 5 } }))
      t = createCoalescingStorage<St>(() => f.raw, { journal: J })
      expect((await t.getItem('k'))!.state.active).toEqual({ sets: 5 })
      f.data.set('k:active', JSON.stringify({ at: 500, value: { sets: 9 } })) // stale: workout finished since
      expect((await t.getItem('k'))!.state.active).toEqual({ sets: 1 })
      f.data.set('k:active', '{broken')
      expect((await t.getItem('k'))!.state.active).toEqual({ sets: 1 })
    })

    it('a finished workout cannot be resurrected by an older journal (crash after the big write)', async () => {
      const f = fakeRaw()
      t = createCoalescingStorage<St>(() => f.raw, { journal: J })
      await t.getItem('k')
      t.setItem('k', val(null))
      t.setItem('k', val({ sets: 3 }))
      await vi.advanceTimersByTimeAsync(200) // journal at ~t0
      await vi.advanceTimersByTimeAsync(5)
      t.setItem('k', val(null, [1, 2, 3, 4])) // finish
      await vi.advanceTimersByTimeAsync(400)
      t.dispose()
      const t2 = createCoalescingStorage<St>(() => f.raw, { journal: J })
      expect((await t2.getItem('k'))!.state.active).toBeNull()
      t2.dispose()
    })
  })
})
