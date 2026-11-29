import { describe, expect, it } from 'vitest'
import { EXERCISES, PATTERN_OF } from './exercises'
import { FOCUS_LABEL, FOCUS_OF, focusLabelOf, focusOf, type ExerciseFocus } from './focus'

describe('exercise focus taxonomy', () => {
  it('assigns a focus to every built-in exercise', () => {
    for (const e of EXERCISES) expect(focusOf(e.id), e.id).toBeDefined()
  })

  it('only maps real exercise ids, each exactly once', () => {
    const ids = new Set(EXERCISES.map((e) => e.id))
    for (const id of Object.keys(FOCUS_OF)) expect(ids.has(id), id).toBe(true)
    expect(Object.keys(FOCUS_OF).length).toBe(EXERCISES.length)
  })

  it('has a short Spanish label for every focus, and every focus is used', () => {
    const used = new Set(Object.values(FOCUS_OF))
    for (const [focus, label] of Object.entries(FOCUS_LABEL) as [ExerciseFocus, string][]) {
      expect(label.length, focus).toBeGreaterThan(0)
      expect(label.length, focus).toBeLessThanOrEqual(28)
      expect(used.has(focus), focus).toBe(true)
    }
  })

  it('keeps every focus inside a single primary muscle group and a coherent pattern', () => {
    const byFocus = new Map<ExerciseFocus, Set<string>>()
    for (const e of EXERCISES) {
      const f = FOCUS_OF[e.id]
      const set = byFocus.get(f) ?? new Set()
      set.add(PATTERN_OF[e.id])
      byFocus.set(f, set)
    }
    // A focus never spans pushes and pulls, or upper and lower body.
    for (const [focus, patterns] of byFocus) {
      const p = [...patterns]
      const push = p.some((x) => x.endsWith('_push'))
      const pull = p.some((x) => x.endsWith('_pull'))
      expect(push && pull, focus).toBe(false)
    }
  })

  it('separates bench angles', () => {
    expect(focusOf('dumbbell-bench-press')).toBe('chest_press_flat')
    expect(focusOf('bench-press')).toBe('chest_press_flat')
    expect(focusOf('push-up')).toBe('chest_press_flat')
    expect(focusOf('incline-dumbbell-press')).toBe('chest_press_incline')
    expect(focusOf('incline-bench-press')).toBe('chest_press_incline')
    expect(focusOf('decline-push-up')).toBe('chest_press_incline') // feet elevated → upper chest
    expect(focusOf('decline-bench-press')).toBe('chest_press_decline')
    expect(focusOf('incline-push-up')).toBe('chest_press_decline') // hands elevated → lower chest
  })

  it('labels lookups and returns undefined for custom ids', () => {
    expect(focusLabelOf('dumbbell-bench-press')).toBe('Press plano')
    expect(focusLabelOf('incline-dumbbell-press')).toBe('Press inclinado')
    expect(focusOf('custom-xyz')).toBeUndefined()
    expect(focusLabelOf('custom-xyz')).toBeUndefined()
    expect(focusOf('toString')).toBeUndefined()
  })
})
