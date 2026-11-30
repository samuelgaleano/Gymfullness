import { afterEach, describe, expect, it, vi } from 'vitest'
import { aroundNav, setRoutePreloader } from './motion'

describe('aroundNav — latest navigation wins', () => {
  afterEach(() => {
    setRoutePreloader(() => undefined)
    vi.useRealTimers()
  })

  it('a navigation still waiting for its chunk never lands after a newer one', async () => {
    let releaseA!: () => void
    const slow = new Promise<void>((r) => (releaseA = r))
    setRoutePreloader((path) => (path === '/profile' ? slow : undefined))
    const nav = vi.fn()
    aroundNav(nav, '/profile') // waits for its code…
    aroundNav(nav, '/') // …meanwhile the user taps Hoy: loaded, goes immediately
    expect(nav).toHaveBeenCalledTimes(1)
    expect(nav.mock.calls[0][0]).toBe('/')
    releaseA()
    await slow
    await Promise.resolve()
    expect(nav).toHaveBeenCalledTimes(1) // the stale /profile never fires
  })

  it('a lone slow navigation still goes after the chunk loads (and after the 600 ms safety timer)', async () => {
    vi.useFakeTimers()
    setRoutePreloader(() => new Promise(() => {})) // chunk never arrives
    const nav = vi.fn()
    aroundNav(nav, '/progress')
    expect(nav).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(650)
    expect(nav).toHaveBeenCalledWith('/progress', undefined)
  })
})
