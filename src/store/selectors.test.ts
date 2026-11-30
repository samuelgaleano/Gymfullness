import { describe, expect, it } from 'vitest'
import { useApp, selectSessions, selectRoutines, selectBodyLogs } from './app'

describe('memoised list selectors', () => {
  it('return the same array until the source list changes', () => {
    const st = () => useApp.getState()
    const a = selectSessions(st())
    expect(selectSessions(st())).toBe(a)
    // unrelated update (settings, active session…) keeps the cached result
    useApp.setState({ profile: { ...st().profile, name: 'x' } })
    expect(selectSessions(st())).toBe(a)
    expect(selectRoutines(st())).toBe(selectRoutines(st()))
    expect(selectBodyLogs(st())).toBe(selectBodyLogs(st()))
  })

  it('recompute when the list changes, hiding deleted and unfinished sessions, oldest first', () => {
    const mk = (id: string, startedAt: number, extra: object = {}) => ({ id, name: id, startedAt, endedAt: startedAt + 1, exercises: [], unit: 'kg', ...extra }) as never
    useApp.setState({ sessions: [mk('b', 200), mk('a', 100), mk('d', 300, { deleted: true }), mk('u', 400, { endedAt: undefined })] })
    expect(selectSessions(useApp.getState()).map((s) => s.id)).toEqual(['a', 'b'])
    useApp.setState({ sessions: [] })
    expect(selectSessions(useApp.getState())).toEqual([])
  })
})
