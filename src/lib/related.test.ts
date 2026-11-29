import { describe, expect, it } from 'vitest'
import type { EquipmentProfile, Exercise } from './types'
import { EXERCISES, getBuiltinExercise } from '../data/exercises'
import { focusOf } from '../data/focus'
import { alternatives, isAvailable, relatedExercises } from './recommend'

const ids = (list: Exercise[]) => list.map((e) => e.id)
const rel = (id: string, p: EquipmentProfile | undefined = 'gym', limit?: number) => ids(relatedExercises(id, EXERCISES, p, limit))
const foci = (list: string[]) => new Set(list.map((id) => focusOf(id)))
const PROFILES: (EquipmentProfile | undefined)[] = ['gym', 'home_dumbbells', 'bodyweight', undefined]

describe('relatedExercises — user examples', () => {
  it('flat dumbbell bench press → flat barbell, flat machine and push-ups; never incline/decline', () => {
    const list = rel('dumbbell-bench-press')
    expect(list).toHaveLength(3)
    expect(list).toContain('bench-press')
    expect(list).toContain('machine-chest-press')
    expect(list).toContain('push-up')
    for (const id of list) expect(focusOf(id), id).toBe('chest_press_flat')
    expect(list.some((id) => /incline|decline/.test(id))).toBe(false)
  })

  it('incline dumbbell press → only incline variants', () => {
    const list = rel('incline-dumbbell-press')
    expect(list).toContain('incline-bench-press')
    expect(list).toContain('decline-push-up') // feet-elevated push-up = incline angle
    expect(foci(list)).toEqual(new Set(['chest_press_incline']))
  })

  it('incline barbell press → incline dumbbell, never flat', () => {
    const list = rel('incline-bench-press')
    expect(list).toContain('incline-dumbbell-press')
    expect(foci(list)).toEqual(new Set(['chest_press_incline']))
  })

  it('incline dumbbell press → 3 incline options with varied equipment (barbell, machine, Smith), never flat', () => {
    const list = rel('incline-dumbbell-press')
    expect(list).toHaveLength(3)
    expect(list).toContain('incline-bench-press')
    expect(list).toContain('incline-machine-press')
    expect(foci(list)).toEqual(new Set(['chest_press_incline']))
  })
})

describe('relatedExercises — focus across muscle groups (gym)', () => {
  const cases: [string, string[], string[]][] = [
    // [exercise, must include, must NOT include]
    ['barbell-row', ['dumbbell-row'], ['lat-pulldown', 'pull-up', 'chin-up']],
    ['seated-cable-row', ['barbell-row'], ['lat-pulldown', 'straight-arm-pulldown']],
    ['lat-pulldown', ['pull-up'], ['seated-cable-row', 'barbell-row', 'straight-arm-pulldown']],
    ['pull-up', ['lat-pulldown'], ['inverted-row', 'barbell-row']],
    ['romanian-deadlift', ['dumbbell-romanian-deadlift'], ['back-squat', 'leg-press', 'lying-leg-curl']],
    ['back-squat', ['goblet-squat'], ['romanian-deadlift', 'deadlift', 'bulgarian-split-squat', 'leg-extension']],
    ['bulgarian-split-squat', ['dumbbell-lunge'], ['back-squat', 'leg-press']],
    ['lateral-raise', ['cable-lateral-raise'], ['overhead-press', 'dumbbell-shoulder-press', 'front-raise']],
    ['overhead-press', ['dumbbell-shoulder-press'], ['lateral-raise', 'cable-lateral-raise', 'bench-press']],
    ['face-pull', ['reverse-pec-deck'], ['lateral-raise', 'seated-cable-row']],
    ['barbell-curl', ['dumbbell-curl'], ['hammer-curl', 'triceps-pushdown']],
    ['triceps-pushdown', ['triceps-kickback'], ['overhead-triceps-extension', 'dips', 'biceps']],
    ['overhead-triceps-extension', ['cable-overhead-triceps-extension'], ['triceps-pushdown', 'triceps-kickback']],
    ['lying-leg-curl', ['seated-leg-curl'], ['romanian-deadlift', 'leg-extension']],
    ['hip-thrust', ['glute-bridge'], ['deadlift', 'back-squat']],
    ['standing-calf-raise', ['dumbbell-calf-raise'], ['back-squat']],
    ['plank', ['ab-wheel-rollout', 'dead-bug'], ['crunch', 'russian-twist']],
    ['russian-twist', ['bicycle-crunch'], ['plank', 'crunch']],
    ['dumbbell-fly', ['cable-crossover', 'pec-deck'], ['bench-press', 'dumbbell-bench-press']],
    ['treadmill', ['stationary-bike'], ['burpee']],
  ]
  for (const [id, include, exclude] of cases) {
    it(`${id} keeps its focus`, () => {
      const list = rel(id)
      for (const i of include) expect(list, `${id} should include ${i}`).toContain(i)
      for (const x of exclude) expect(list, `${id} should not include ${x}`).not.toContain(x)
      expect(foci(list), id).toEqual(new Set([focusOf(id)]))
    })
  }
})

describe('relatedExercises — rules', () => {
  it('never returns the exercise itself, never duplicates, respects the limit', () => {
    for (const p of PROFILES)
      for (const e of EXERCISES) {
        const list = rel(e.id, p)
        expect(list, e.id).not.toContain(e.id)
        expect(new Set(list).size, e.id).toBe(list.length)
        expect(list.length, e.id).toBeLessThanOrEqual(3)
      }
    expect(rel('dumbbell-bench-press', 'gym', 2)).toHaveLength(2)
    expect(rel('dumbbell-bench-press', 'gym', 0)).toEqual([])
    expect(rel('dumbbell-bench-press', 'gym', 5).length).toBeGreaterThan(3)
  })

  it('only suggests exercises doable with the profile equipment', () => {
    for (const p of PROFILES)
      for (const e of EXERCISES)
        for (const r of relatedExercises(e.id, EXERCISES, p)) expect(isAvailable(r, p), `${e.id} → ${r.id} (${p})`).toBe(true)
  })

  it('bodyweight profile: flat press → push-ups only; rows → inverted/band row', () => {
    expect(rel('dumbbell-bench-press', 'bodyweight')).toEqual(['push-up', 'knee-push-up'])
    expect(new Set(rel('barbell-row', 'bodyweight'))).toEqual(new Set(['inverted-row', 'band-row']))
    expect(rel('lat-pulldown', 'bodyweight')).toContain('pull-up')
  })

  it('home dumbbells profile: barbell bench → dumbbell flat press + push-ups, no incline', () => {
    const list = rel('bench-press', 'home_dumbbells')
    expect(list).toContain('dumbbell-bench-press')
    expect(list).toContain('push-up')
    expect(foci(list)).toEqual(new Set(['chest_press_flat']))
  })

  it('prefers equipment variety over several variants of the same implement', () => {
    const list = relatedExercises('dumbbell-bench-press', EXERCISES, 'gym')
    const fam = list.map((e) => e.equipment.filter((q) => q !== 'bench')[0])
    expect(new Set(fam).size).toBe(3)
    expect(ids(list)).not.toContain('dumbbell-floor-press') // same implement as the target
  })

  it('falls back to same pattern + primary only when the focus has fewer than 2 options', () => {
    // hammer curl is the only neutral-grip curl → fill with regular curls (same pattern + primary)
    const list = rel('hammer-curl')
    expect(list.length).toBe(3)
    for (const id of list) expect(getBuiltinExercise(id)!.primary).toBe('biceps')
    // a focus with ≥2 options never pulls in other foci
    expect(foci(rel('lateral-raise'))).toEqual(new Set(['lateral_raise']))
  })

  it('a chest press never borrows a press at another bench angle (incline stays incline)', () => {
    const ANGLES = ['chest_press_flat', 'chest_press_incline', 'chest_press_decline']
    for (const p of PROFILES)
      for (const e of EXERCISES) {
        const f = focusOf(e.id)
        if (!f || !ANGLES.includes(f)) continue
        const list = rel(e.id, p)
        // a same-angle option is never mixed with other angles (an all-other-angle list is only the
        // last-resort alternatives() fallback, captioned «Ejercicios parecidos»)
        if (!list.some((r) => focusOf(r) === f)) continue
        for (const r of list) {
          const rf = focusOf(r)
          if (rf && ANGLES.includes(rf)) expect(rf, `${e.id} → ${r} (${p})`).toBe(f)
        }
      }
    // decline barbell press: the only other decline option, no flat/incline filler
    expect(rel('decline-bench-press')).toEqual(['incline-push-up'])
    // incline dumbbell press at home: the feet-elevated push-up, never the flat dumbbell presses
    const home = rel('incline-dumbbell-press', 'home_dumbbells')
    expect(home).toContain('decline-push-up')
    expect(home).not.toContain('dumbbell-bench-press')
    expect(home).not.toContain('dumbbell-floor-press')
  })

  it('keeps the stimulus: loaded squats prefer loaded squats over holds and jumps', () => {
    const front = rel('front-squat')
    expect(front).toContain('back-squat') // same implement, but the obvious substitute
    expect(front).not.toContain('wall-sit')
    expect(front).not.toContain('jump-squat')
    const back = rel('back-squat')
    expect(back).not.toContain('wall-sit')
    expect(back).not.toContain('jump-squat')
    // holds / jumps only fill in when nothing else with the same focus fits
    const bw = rel('back-squat', 'bodyweight')
    expect(bw[0]).toBe('bodyweight-squat')
    expect(bw.length).toBe(2)
    // a timed hold still gets other squats
    expect(rel('wall-sit', 'bodyweight').length).toBeGreaterThan(0)
  })

  it('custom exercises fall back to alternatives()', () => {
    const custom: Exercise = { ...getBuiltinExercise('dumbbell-bench-press')!, id: 'my-press', name: 'Mi press', custom: true }
    const all = [...EXERCISES, custom]
    expect(ids(relatedExercises('my-press', all, 'gym'))).toEqual(ids(alternatives('my-press', all, 'gym', 3)))
    // custom exercises are never offered as focus matches for built-ins
    expect(rel('dumbbell-bench-press')).not.toContain('my-press')
    expect(ids(relatedExercises('dumbbell-bench-press', all, 'gym'))).not.toContain('my-press')
  })

  it('unknown ids return nothing', () => {
    expect(rel('does-not-exist')).toEqual([])
  })

  it('is deterministic', () => {
    for (const p of PROFILES)
      for (const e of EXERCISES) expect(rel(e.id, p)).toEqual(rel(e.id, p))
    const shuffled = [...EXERCISES].reverse()
    // focus / pattern tiers are independent of the order of `all` (the last-resort alternatives() keeps its own order)
    const tiered = EXERCISES.filter((e) => rel(e.id).every((r) => focusOf(r) === focusOf(e.id)))
    expect(tiered.length).toBeGreaterThan(90)
    for (const e of tiered) expect(ids(relatedExercises(e.id, shuffled, 'gym')), e.id).toEqual(rel(e.id))
  })
})
