import { describe, expect, it } from 'vitest'
import type { Equipment, EquipmentProfile, Level } from '../types'
import { getBuiltinExercise } from '../../data/exercises'
import { focusOf } from '../../data/focus'
import { PROFILE_EQUIPMENT, LEVEL_RANK } from '../recommend'
import { composeWorkout, equipmentNeeded, estimateMinutes, parseWorkoutRequest, titleForRequest, type ComposedWorkout } from './compose'

const ALL: Equipment[] = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'band', 'smith', 'ez_bar', 'pullup_bar', 'bench', 'medicine_ball', 'landmine', 'box', 'jump_rope', 'heavy_bag']

interface Expect {
  /** Profile equipment (default gym). */
  eq?: EquipmentProfile
  level?: Level
  count?: [number, number]
  /** Every one of these foci appears. */
  foci?: string[]
  /** At least one of these foci appears. */
  anyFoci?: string[]
  /** None of these primary muscles appears (outside warm-up / core). */
  notPrimary?: string[]
  /** Equipment the session may use. */
  allowed?: Equipment[]
  minutes?: [number, number]
  name?: RegExp
  /** Roles in this relative order (each one must be present). */
  roles?: string[]
}

const BW: Equipment[] = ['bodyweight']
const DB: Equipment[] = ['dumbbell', 'bench', 'bodyweight']

const TABLE: [string, Expect | null][] = [
  // --- sport / power
  ['entrenamiento enfocado a potencia de boxeo', { count: [5, 8], foci: ['power_lower', 'power_rotational', 'power_upper', 'combat_rounds', 'core_anti_rotation'], roles: ['warmup', 'power', 'rounds', 'core'], minutes: [38, 52], name: /boxeo/i }],
  ['hazme un entreno de potencia para boxeo en casa', { eq: 'home_dumbbells', count: [4, 8], foci: ['combat_rounds'], anyFoci: ['power_lower', 'squat'], allowed: [...PROFILE_EQUIPMENT.home_dumbbells!] }],
  ['boxeo sin equipo 30 min', { count: [4, 7], foci: ['combat_rounds'], allowed: BW, minutes: [24, 34] }],
  ['quiero un entreno de mma', { count: [4, 8], foci: ['combat_rounds'] }],
  ['potencia de piernas', { count: [4, 8], foci: ['power_lower'], notPrimary: ['chest', 'back', 'biceps', 'triceps'], name: /potencia/i }],
  ['entreno explosivo 40 minutos', { count: [4, 8], anyFoci: ['power_lower', 'power_upper'], minutes: [33, 46] }],
  // --- areas
  ['rutina rápida de pierna', { count: [4, 6], foci: ['squat', 'hip_hinge'], notPrimary: ['chest', 'back', 'shoulders', 'biceps', 'triceps'], minutes: [20, 30], name: /pierna/i }],
  ['full body 30 min en casa con mancuernas', { count: [4, 7], foci: ['squat', 'chest_press_flat', 'horizontal_row'], allowed: DB, minutes: [25, 34] }],
  ['pecho y tríceps una hora', { count: [6, 8], foci: ['chest_press_flat', 'triceps_press'], notPrimary: ['quads', 'back', 'biceps', 'hamstrings'], minutes: [52, 68], name: /pecho y tr/i }],
  ['quiero entrenar espalda y bíceps', { count: [4, 8], foci: ['vertical_pull', 'horizontal_row', 'biceps_curl'], notPrimary: ['chest', 'quads'] }],
  ['hazme un entreno de glúteo', { count: [4, 8], foci: ['hip_thrust'], notPrimary: ['chest', 'back'] }],
  ['ármame una rutina de hombro', { count: [3, 8], foci: ['overhead_press', 'lateral_raise'] }],
  ['dame un entreno de brazos 30 minutos', { count: [4, 7], foci: ['biceps_curl'], anyFoci: ['triceps_press', 'triceps_extension', 'triceps_overhead'], minutes: [24, 34] }],
  ['rutina de tren superior', { count: [4, 8], foci: ['chest_press_flat', 'horizontal_row'], notPrimary: ['quads', 'glutes', 'hamstrings'] }],
  ['entreno de tren inferior sin equipo', { count: [3, 8], allowed: BW, notPrimary: ['chest', 'back', 'shoulders'] }],
  ['quiero hacer core 20 minutos', { count: [3, 6], notPrimary: ['chest', 'back', 'quads'], minutes: [14, 24] }],
  ['hazme un entreno', { count: [4, 8], foci: ['squat', 'chest_press_flat', 'horizontal_row'], name: /full body/i }],
  ['hazme un entreno en el gym de pierna una hora', { eq: 'bodyweight', allowed: ALL, count: [5, 8], foci: ['squat'], minutes: [52, 68] }],
  // --- goals
  ['entreno de fuerza tren superior 45 min', { count: [4, 7], foci: ['chest_press_flat', 'horizontal_row'], name: /fuerza/i }],
  ['rutina quema grasa en casa', { eq: 'bodyweight', count: [5, 8], anyFoci: ['conditioning', 'full_body'], allowed: [...PROFILE_EQUIPMENT.bodyweight!] }],
  ['rutina de hipertrofia de pecho', { count: [3, 8], foci: ['chest_press_flat'], name: /hipertrofia/i }],
  ['entreno de resistencia full body', { count: [4, 8], foci: ['squat'] }],
  ['cardio sin equipo 20 min', { count: [4, 7], allowed: BW, anyFoci: ['conditioning'], minutes: [16, 24], name: /cardio/i }],
  ['cardio 30 min', { count: [3, 5], foci: ['cardio_machine'], minutes: [26, 34] }],
  ['dame una rutina de movilidad', { count: [5, 8], allowed: ['bodyweight', 'band'], name: /movilidad/i }],
  ['rutina rápida principiante de pierna', { level: 'advanced', count: [3, 6], foci: ['squat'] }],
  // --- not workout requests
  ['80 por 10', null],
  ['hola', null],
  ['qué rutina me toca hoy', null],
  ['¿cómo hago una sentadilla?', null],
  ['mi rutina de pierna está muy pesada', null],
  ['la rutina de pecho de ayer fue dura', null],
  ['no quiero entrenar pierna', null],
  ['iniciar entreno libre', null],
  ['empieza la rutina', null],
  ['asdf qwer zxcv', null],
  ['cuánto descanso me queda', null],
]

const roleIndex = (w: ComposedWorkout, role: string) => w.items.findIndex((i) => i.role === role)

describe('composeWorkout — request table', () => {
  it('covers at least 25 requests', () => {
    expect(TABLE.length).toBeGreaterThanOrEqual(25)
  })

  for (const [request, want] of TABLE) {
    it(`«${request}» → ${want ? 'workout' : 'null'}`, () => {
      const eq = want?.eq ?? 'gym'
      const w = composeWorkout(request, { profile: { goal: 'muscle', level: want?.level ?? 'intermediate' }, equipment: eq, unit: 'kg' })
      if (!want) {
        expect(w).toBeNull()
        return
      }
      expect(w, request).not.toBeNull()
      if (!w) return
      const [lo, hi] = want.count ?? [3, 8]
      expect(w.items.length, `${request}: ${w.items.map((i) => i.exerciseId).join(', ')}`).toBeGreaterThanOrEqual(lo)
      expect(w.items.length).toBeLessThanOrEqual(hi)
      const foci = w.items.map((i) => focusOf(i.exerciseId))
      for (const f of want.foci ?? []) expect(foci, `${request} misses ${f}: ${w.items.map((i) => i.exerciseId).join(', ')}`).toContain(f)
      if (want.anyFoci) expect(want.anyFoci.some((f) => foci.includes(f as never)), `${request}: ${foci.join(', ')}`).toBe(true)
      const allowed = want.allowed ?? (eq === 'gym' ? ALL : [...PROFILE_EQUIPMENT[eq]!])
      for (const it of w.items) {
        const ex = getBuiltinExercise(it.exerciseId)!
        expect(ex, it.exerciseId).toBeDefined()
        expect(ex.equipment.every((q) => allowed.includes(q)), `${request}: ${ex.id} needs ${ex.equipment.join('+')}`).toBe(true)
        if (want.notPrimary && it.role !== 'warmup' && it.role !== 'core') expect(want.notPrimary, `${request}: ${ex.id}`).not.toContain(ex.primary)
      }
      if (want.minutes) {
        expect(w.minutes, request).toBeGreaterThanOrEqual(want.minutes[0])
        expect(w.minutes, request).toBeLessThanOrEqual(want.minutes[1])
      }
      if (want.name) expect(w.name).toMatch(want.name)
      if (want.roles) {
        const idx = want.roles.map((r) => roleIndex(w, r))
        for (const [k, i] of idx.entries()) expect(i, `${request}: role ${want.roles[k]} missing`).toBeGreaterThanOrEqual(0)
        expect([...idx].sort((a, b) => a - b), `${request}: role order`).toEqual(idx)
      }
    })
  }
})

describe('composeWorkout — structure and prescription', () => {
  const gym = { profile: { goal: 'muscle' as const, level: 'intermediate' as const }, equipment: 'gym' as const }

  it('is deterministic for the same input', () => {
    for (const [request] of TABLE) expect(JSON.stringify(composeWorkout(request, gym))).toBe(JSON.stringify(composeWorkout(request, gym)))
  })

  it('never repeats an exercise and keeps values inside the routine limits', () => {
    for (const [request, want] of TABLE) {
      if (!want) continue
      const w = composeWorkout(request, { ...gym, equipment: want.eq ?? 'gym' })!
      const ids = w.items.map((i) => i.exerciseId)
      expect(new Set(ids).size, request).toBe(ids.length)
      for (const it of w.items) {
        const ex = getBuiltinExercise(it.exerciseId)!
        expect(it.sets).toBeGreaterThanOrEqual(1)
        expect(it.sets).toBeLessThanOrEqual(6)
        expect(it.restSec).toBeGreaterThanOrEqual(10)
        expect(it.restSec).toBeLessThanOrEqual(600)
        if (ex.kind === 'time') {
          expect(it.targetSeconds, `${request}: ${ex.id}`).toBeGreaterThan(0)
          expect(it.repsMin).toBe(0)
        } else {
          expect(it.targetSeconds).toBeUndefined()
          expect(it.repsMin).toBeGreaterThan(0)
          expect(it.repsMax).toBeGreaterThanOrEqual(it.repsMin)
        }
      }
      expect(w.rationale.length, request).toBeGreaterThan(20)
      expect(w.name.length).toBeLessThanOrEqual(60)
      expect(w.focus.split(' · ').length).toBeLessThanOrEqual(3)
    }
  })

  it('boxing power: explosive work early with low reps and long rests, rounds by time, anti-rotation core last', () => {
    const w = composeWorkout('entrenamiento enfocado a potencia de boxeo', gym)!
    const power = w.items.filter((i) => i.role === 'power')
    expect(power.length).toBeGreaterThanOrEqual(3)
    for (const p of power) {
      expect(p.repsMax).toBeLessThanOrEqual(6)
      expect(p.restSec).toBeGreaterThanOrEqual(60)
    }
    const rounds = w.items.find((i) => i.role === 'rounds')!
    expect(rounds.targetSeconds).toBeGreaterThanOrEqual(120)
    expect(focusOf(w.items[w.items.length - 1].exerciseId)).toBe('core_anti_rotation')
    expect(w.items[0].role).toBe('warmup')
  })

  it('honors the level: a beginner never gets advanced exercises; an advanced lifter can', () => {
    const beginner = composeWorkout('hazme un entreno de potencia', { ...gym, profile: { level: 'beginner' } })!
    for (const it of beginner.items) expect(LEVEL_RANK[getBuiltinExercise(it.exerciseId)!.level], it.exerciseId).toBeLessThan(2)
    const home = composeWorkout('entreno explosivo sin equipo', { ...gym, profile: { level: 'advanced' } })!
    expect(home.items.map((i) => i.exerciseId)).toContain('plyometric-push-up')
  })

  it('the request text overrides the profile equipment, both ways', () => {
    const home = composeWorkout('pierna en casa sin equipo', gym)!
    expect(equipmentNeeded(home.items)).toEqual(['bodyweight'])
    const toGym = composeWorkout('pierna en el gym', { ...gym, equipment: 'bodyweight' })!
    expect(equipmentNeeded(toGym.items).some((e) => e !== 'bodyweight')).toBe(true)
  })

  it('sizes the session to the requested duration', () => {
    const short = composeWorkout('full body 20 minutos', gym)!
    const long = composeWorkout('full body una hora', gym)!
    expect(short.minutes).toBeLessThan(long.minutes)
    expect(short.items.length).toBeLessThanOrEqual(long.items.length)
    expect(composeWorkout('rutina rápida de pecho', gym)!.minutes).toBeLessThanOrEqual(30)
  })

  it('uses the profile goal when the text names none', () => {
    const strength = composeWorkout('hazme un entreno de pierna', { ...gym, profile: { goal: 'strength', level: 'intermediate' } })!
    const muscle = composeWorkout('hazme un entreno de pierna', gym)!
    expect(strength.items[0].repsMax).toBeLessThan(muscle.items[0].repsMax)
  })

  it('force composes a general session for any text (used by the build_workout tool)', () => {
    expect(composeWorkout('lo que tú quieras', gym)).toBeNull()
    const w = composeWorkout('lo que tú quieras', { ...gym, force: true })!
    expect(w.items.length).toBeGreaterThanOrEqual(4)
  })
})

describe('parseWorkoutRequest / helpers', () => {
  it('parses durations, quick, equipment and level', () => {
    expect(parseWorkoutRequest('pierna 45 minutos')?.minutes).toBe(45)
    expect(parseWorkoutRequest('pecho una hora')?.minutes).toBe(60)
    expect(parseWorkoutRequest('rutina de espalda de media hora')?.minutes).toBe(30)
    expect(parseWorkoutRequest('full body treinta minutos')?.minutes).toBe(30)
    expect(parseWorkoutRequest('rutina rápida de pierna')?.quick).toBe(true)
    expect(parseWorkoutRequest('cardio sin equipo 20 min')?.equipment?.allowed).toEqual(['bodyweight'])
    expect(parseWorkoutRequest('hazme pierna con mancuernas')?.equipment?.allowed).toEqual(['dumbbell', 'bench', 'bodyweight'])
    expect(parseWorkoutRequest('rutina de boxeo con saco y cuerda')?.equipment?.allowed).toEqual(expect.arrayContaining(['heavy_bag', 'jump_rope']))
    expect(parseWorkoutRequest('entreno de pierna para principiante')?.level).toBe('beginner')
    expect(parseWorkoutRequest('entreno de pecho avanzado')?.level).toBe('advanced')
    expect(parseWorkoutRequest('entrenamiento enfocado a potencia de boxeo')?.style).toBe('boxing')
    expect(parseWorkoutRequest('pecho y tríceps una hora')?.areas).toEqual(['chest', 'triceps'])
  })

  it('estimates minutes and titles', () => {
    const w = composeWorkout('pecho y tríceps una hora', { equipment: 'gym' })!
    expect(estimateMinutes(w.items)).toBe(w.minutes)
    expect(titleForRequest('hazme un entreno de potencia para boxeo')).toBe('Potencia para boxeo')
    expect(titleForRequest('algo para hoy')).toBe('Entreno a tu medida')
  })
})

describe('composeWorkout — constraints, intervals, sports (refine flow)', () => {
  const gym = { profile: { goal: 'muscle' as const, level: 'intermediate' as const }, equipment: 'gym' as const }
  const ids = (w: ComposedWorkout | null) => (w?.items ?? []).map((i) => i.exerciseId)
  const eqOf = (w: ComposedWorkout | null) => equipmentNeeded(w?.items ?? [])

  it('"sin mancuernas" is a constraint, never a request for dumbbells', () => {
    for (const r of ['rutina de pierna. Cambio: sin mancuernas', 'pierna sin mancuernas']) {
      const w = composeWorkout(r, gym)!
      expect(w, r).not.toBeNull()
      expect(eqOf(w), `${r}: ${ids(w).join(', ')}`).not.toContain('dumbbell')
      expect(w.spec.exclude).toContain('dumbbell')
      expect(w.spec.equipment).toBeNull()
    }
  })

  it('"sin barra" drops barbell / EZ / Smith work; "solo máquinas" stays on machines', () => {
    const w = composeWorkout('rutina de pierna. Cambio: sin barra', gym)!
    for (const e of ['barbell', 'ez_bar', 'smith'] as const) expect(eqOf(w), ids(w).join(', ')).not.toContain(e)
    const base = composeWorkout('rutina de pierna', gym)!
    expect(ids(w)).not.toEqual(ids(base))
    const m = composeWorkout('rutina de pierna. Cambio: solo máquinas', gym)!
    for (const e of eqOf(m)) expect(['machine', 'cable', 'smith', 'bodyweight', 'bench']).toContain(e)
  })

  it('"sin cardio" removes conditioning instead of adding it', () => {
    const w = composeWorkout('pierna quema grasa sin cardio', gym)!
    expect(w.items.some((i) => i.role === 'conditioning' || i.role === 'cardio'), ids(w).join(', ')).toBe(false)
    const leg = composeWorkout('rutina de pierna. Cambio: sin cardio', gym)!
    expect(ids(leg)).not.toContain('jump-rope')
    expect(leg.spec.style).toBeNull()
  })

  it('"menos ejercicios" shortens the list', () => {
    const base = composeWorkout('rutina de pierna', gym)!
    const fewer = composeWorkout('rutina de pierna. Cambio: menos ejercicios', gym)!
    expect(fewer.items.length).toBeLessThan(base.items.length)
    expect(fewer.items.length).toBeGreaterThanOrEqual(3)
  })

  it('HIIT / tabata / circuits are timed conditioning work, not barbell lifts', () => {
    for (const r of ['hiit 15 minutos', 'tabata de 15 min', 'circuito de 20 min', 'hiit 20 minutos en casa']) {
      const w = composeWorkout(r, gym)!
      expect(w, r).not.toBeNull()
      for (const it of w.items) expect(['conditioning', 'warmup'], `${r}: ${it.exerciseId}`).toContain(it.role)
      expect(eqOf(w), r).not.toContain('barbell')
      expect(w.items.filter((i) => i.role === 'conditioning').length, r).toBeGreaterThanOrEqual(2)
    }
    const tabata = composeWorkout('tabata de 15 min', gym)!
    for (const it of tabata.items.filter((i) => i.role === 'conditioning')) expect([it.sets, it.targetSeconds, it.restSec]).toEqual([8, 20, 10])
    expect(composeWorkout('hiit 15 minutos', gym)!.name).toMatch(/HIIT/)
  })

  it('short boxing sessions keep the warm-up and the rounds (and start with the warm-up)', () => {
    for (const r of ['entreno de boxeo 25 min', 'entreno de boxeo rapido', 'entreno de boxeo sin equipo 20 min', 'boxeo 20 minutos']) {
      const w = composeWorkout(r, gym)!
      const roles = w.items.map((i) => i.role)
      expect(roles[0], `${r}: ${ids(w).join(', ')}`).toBe('warmup')
      expect(roles, `${r}: ${ids(w).join(', ')}`).toContain('rounds')
    }
    const power = composeWorkout('potencia 20 minutos', gym)!
    expect(power.items[0].role).toBe('warmup')
  })

  it('upper-body power is explosive and never uses regressions', () => {
    const w = composeWorkout('potencia de tren superior en casa', gym)!
    expect(ids(w)).toContain('plyometric-push-up')
    expect(ids(w)).not.toContain('knee-push-up')
  })

  it('sport requests get a sport template and name (not a generic full body)', () => {
    const swim = composeWorkout('hazme un entreno para natación', gym)!
    expect(swim.name).toMatch(/nataci/i)
    expect(swim.items.map((i) => focusOf(i.exerciseId))).toContain('vertical_pull')
    expect(ids(swim)).not.toContain('bench-press')
    const run = composeWorkout('dame un entreno de 20 minutos para correr mejor', gym)!
    expect(run.name).toMatch(/correr/i)
    expect(ids(run)).not.toContain('treadmill')
    expect(run.items.map((i) => focusOf(i.exerciseId))).toContain('split_squat')
    const tennis = composeWorkout('dame un entreno para tenis', gym)!
    expect(tennis.items.map((i) => focusOf(i.exerciseId))).toContain('power_rotational')
  })
})

