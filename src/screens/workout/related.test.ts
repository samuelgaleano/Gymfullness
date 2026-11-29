import { describe, expect, it } from 'vitest'
import { EXERCISES, focusOf, getBuiltinExercise } from '@/data/exercises'
import { equipmentHint, isHorizontalSwipe, pickRelated, relatedCaption, SWIPE_MIN_PX } from './related'

const ids = (l: { id: string }[]) => l.map((e) => e.id)

describe('isHorizontalSwipe', () => {
  it('needs at least the minimum sideways travel', () => {
    expect(isHorizontalSwipe(SWIPE_MIN_PX - 1, 0)).toBe(false)
    expect(isHorizontalSwipe(SWIPE_MIN_PX, 0)).toBe(true)
    expect(isHorizontalSwipe(-SWIPE_MIN_PX - 20, 4)).toBe(true)
  })
  it('ignores mostly vertical gestures (scrolling)', () => {
    expect(isHorizontalSwipe(60, 50)).toBe(false)
    expect(isHorizontalSwipe(10, 200)).toBe(false)
    expect(isHorizontalSwipe(90, 40)).toBe(true)
  })
  it('rejects NaN / infinite input', () => {
    expect(isHorizontalSwipe(Number.NaN, 0)).toBe(false)
    expect(isHorizontalSwipe(Infinity, 0)).toBe(false)
  })
})

describe('equipmentHint', () => {
  it('names the main tool, never the bench when something else is needed', () => {
    expect(equipmentHint(getBuiltinExercise('bench-press')!)).toBe('Barra')
    expect(equipmentHint(getBuiltinExercise('dumbbell-bench-press')!)).toBe('Mancuernas')
    expect(equipmentHint(getBuiltinExercise('machine-chest-press')!)).toBe('Máquina')
    expect(equipmentHint(getBuiltinExercise('push-up')!)).toBe('Peso corporal')
  })
  it('falls back sensibly', () => {
    expect(equipmentHint({ equipment: ['bench'] })).toBe('Banco')
    expect(equipmentHint({ equipment: [] })).toBe('Peso corporal')
  })
})

describe('relatedCaption', () => {
  it('shows the focus label once', () => {
    expect(relatedCaption('dumbbell-bench-press')).toBe('Mismo enfoque · Press plano')
    expect(relatedCaption('incline-dumbbell-press')).toBe('Mismo enfoque · Press inclinado')
  })
  it('only claims «Mismo enfoque» when every row shares the focus', () => {
    const same = pickRelated('incline-dumbbell-press', EXERCISES, 'gym')
    expect(relatedCaption('incline-dumbbell-press', same)).toBe('Mismo enfoque · Press inclinado')
    const home = pickRelated('incline-dumbbell-press', EXERCISES, 'home_dumbbells')
    expect(ids(home)).not.toContain('dumbbell-bench-press')
    expect(relatedCaption('incline-dumbbell-press', home)).toBe('Mismo enfoque · Press inclinado')
    // hammer curl borrows regular curls → neutral caption
    const hammer = pickRelated('hammer-curl', EXERCISES, 'gym')
    expect(hammer.length).toBeGreaterThan(0)
    expect(relatedCaption('hammer-curl', hammer)).toBe('Ejercicios parecidos')
    // every profile / exercise: the caption never lies
    for (const p of ['gym', 'home_dumbbells', 'bodyweight'] as const)
      for (const ex of EXERCISES) {
        const list = pickRelated(ex.id, EXERCISES, p)
        if (relatedCaption(ex.id, list).startsWith('Mismo enfoque'))
          for (const r of list) expect(focusOf(r.id), `${ex.id} → ${r.id} (${p})`).toBe(focusOf(ex.id))
      }
  })
  it('custom / unknown exercises get a neutral caption', () => {
    expect(relatedCaption('custom_xyz')).toBe('Ejercicios parecidos')
    expect(relatedCaption(undefined)).toBe('Ejercicios parecidos')
  })
})

describe('pickRelated', () => {
  it('flat dumbbell press → 3 flat-press options (user example)', () => {
    const list = pickRelated('dumbbell-bench-press', EXERCISES, 'gym')
    expect(ids(list)).toEqual(expect.arrayContaining(['bench-press', 'machine-chest-press', 'push-up']))
    expect(list).toHaveLength(3)
    for (const e of list) expect(focusOf(e.id)).toBe('chest_press_flat')
  })
  it('incline dumbbell press → incline options only', () => {
    const list = pickRelated('incline-dumbbell-press', EXERCISES, 'gym')
    expect(list.length).toBeGreaterThanOrEqual(2)
    for (const e of list) expect(focusOf(e.id)).toBe('chest_press_incline')
  })
  it('drops exercises already in the session and keeps the same-focus quality', () => {
    const list = pickRelated('dumbbell-bench-press', EXERCISES, 'gym', ['bench-press', 'dumbbell-bench-press'])
    expect(ids(list)).not.toContain('bench-press')
    expect(ids(list)).not.toContain('dumbbell-bench-press')
    expect(list.length).toBeGreaterThanOrEqual(2)
    expect(list.length).toBeLessThanOrEqual(3)
    for (const e of list) expect(focusOf(e.id)).toBe('chest_press_flat')
  })
  it('first picks match relatedExercises order when nothing is excluded', () => {
    const a = ids(pickRelated('barbell-row', EXERCISES, 'gym'))
    const b = ids(pickRelated('barbell-row', EXERCISES, 'gym', ['some-other-id']))
    expect(b).toEqual(a)
  })
  it('respects the limit and handles empty input', () => {
    expect(pickRelated('dumbbell-bench-press', EXERCISES, 'gym', [], 2)).toHaveLength(2)
    expect(pickRelated(undefined, EXERCISES, 'gym')).toEqual([])
    expect(pickRelated('dumbbell-bench-press', EXERCISES, 'gym', [], 0)).toEqual([])
  })
  it('never returns the exercise itself, for every built-in exercise', () => {
    for (const ex of EXERCISES) {
      const list = pickRelated(ex.id, EXERCISES, 'gym', [])
      expect(ids(list)).not.toContain(ex.id)
      expect(list.length).toBeLessThanOrEqual(3)
    }
  })
})
