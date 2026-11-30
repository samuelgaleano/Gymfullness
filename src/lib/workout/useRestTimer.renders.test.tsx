import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useRestTimer } from './useRestTimer'

describe('useRestTimer render rate', () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }))
  afterEach(() => vi.useRealTimers())

  it('re-renders once per visible second, not on every 250 ms sample', () => {
    let renders = 0
    const rest = { startedAt: 1_000_000, durationSec: 30, endsAt: 1_030_000, nextExIndex: 0, nextSetIndex: 0 }
    const { result } = renderHook(() => {
      renders++
      return useRestTimer(rest)
    })
    const before = renders
    for (let i = 0; i < 40; i++) {
      act(() => {
        vi.advanceTimersByTime(250)
      })
    }
    const during = renders - before
    expect(during).toBeLessThanOrEqual(11) // ~1 per second (was ~40 at 4 Hz)
    expect(during).toBeGreaterThanOrEqual(9)
    expect(result.current.remainingSec).toBe(20)
  })
})
