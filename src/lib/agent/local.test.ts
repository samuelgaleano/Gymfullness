import { describe, expect, it } from 'vitest'
import { useApp } from '@/store/app'
import { handleLocally, findDuration, equipmentIntent, localWorkoutCall, unappliedChange } from './local'
import { getExercise } from '@/store/app'
import { getCursorInfo } from '../workout/engine'
import { resetStore, seedPlan, startPlanWorkout } from './testkit'
import type { LocalResult } from './types'

type State = 'idle' | 'workout' | 'rest'
/** [phrase, state, expected] — expected: tool name, `reply:<substring>` or null (falls through to the AI). */
type Row = [string, State, string | null, Record<string, unknown>?]

const TABLE: Row[] = [
  // --- logging sets
  ['80 por 10', 'workout', 'log_set', { weight: 80, reps: 10 }],
  ['ochenta kilos diez reps', 'workout', 'log_set', { weight: 80, reps: 10 }],
  ['80x8', 'workout', 'log_set', { weight: 80, reps: 8 }],
  ['12 reps', 'workout', 'log_set', { reps: 12 }],
  ['100 libras 5 reps', 'workout', 'log_set', { reps: 5 }],
  ['igual', 'workout', 'log_set'],
  ['siguiente', 'workout', 'log_set', {}],
  ['listo', 'workout', 'log_set'],
  ['hecho', 'workout', 'log_set'],
  ['80 por 10', 'idle', 'reply:No hay un entreno'],
  ['siguiente', 'idle', 'reply:No hay un entreno'],
  // --- commands
  ['deshacer', 'workout', 'undo_last_set'],
  ['me equivoqué', 'workout', 'undo_last_set'],
  ['saltar', 'workout', 'skip_exercise'],
  ['siguiente ejercicio', 'workout', 'skip_exercise'],
  ['salta al siguiente ejercicio', 'workout', 'skip_exercise'],
  ['descanso', 'workout', 'start_rest', {}],
  ['descansar 90 segundos', 'workout', 'start_rest', { seconds: 90 }],
  ['descanso de 2 minutos', 'workout', 'start_rest', { seconds: 120 }],
  ['inicia el descanso de un minuto y medio', 'workout', 'start_rest', { seconds: 90 }],
  ['ya', 'rest', 'skip_rest'],
  ['siguiente', 'rest', 'skip_rest'],
  ['sin descanso', 'rest', 'skip_rest'],
  ['más 30 segundos', 'rest', 'adjust_rest', { delta_seconds: 30 }],
  ['+30 s', 'rest', 'adjust_rest', { delta_seconds: 30 }],
  ['terminar entreno', 'workout', 'finish_workout'],
  ['terminar', 'workout', 'finish_workout'],
  // --- body metrics
  ['registra mi peso 78', 'idle', 'log_body_metrics', { weight: 78 }],
  ['anota mi peso 78,5 kilos', 'idle', 'log_body_metrics', { weight: 78.5 }],
  ['me pesé 80', 'idle', 'log_body_metrics', { weight: 80 }],
  ['mi peso es 77', 'idle', 'log_body_metrics', { weight: 77 }],
  ['registra mi peso setenta y ocho', 'idle', 'log_body_metrics', { weight: 78 }],
  ['guarda mi grasa corporal 18', 'idle', 'log_body_metrics', { body_fat: 18 }],
  ['anota cintura 85 y peso 79', 'idle', 'log_body_metrics', { waist: 85, weight: 79 }],
  ['registra mi peso 78', 'workout', 'log_body_metrics', { weight: 78 }],
  ['peso 80', 'workout', 'log_set', { weight: 80 }], // in a workout "peso" is the set weight
  // --- rest left
  ['cuánto descanso me queda', 'rest', 'reply:Te quedan'],
  ['cuánto falta', 'rest', 'reply:Te quedan'],
  ['cuánto descanso me queda', 'workout', 'reply:No hay un descanso'],
  // --- what's next / today
  ['qué sigue', 'workout', 'reply:Ahora'],
  ['qué sigue', 'rest', 'reply:Después del descanso'],
  ['cuál es el siguiente ejercicio', 'workout', 'reply:Luego'],
  ['qué sigue', 'idle', 'get_next_workout'],
  ['qué entreno hoy', 'idle', 'get_next_workout'],
  ['¿Qué me toca hoy?', 'idle', 'get_next_workout'],
  ['qué toca hoy', 'idle', 'get_next_workout'],
  ['empieza el entreno', 'idle', 'start_workout', {}],
  ['vamos a entrenar', 'idle', 'start_workout'],
  ['iniciar entreno libre', 'idle', 'start_workout', { free: true }],
  // --- progress
  ['cómo voy en press de banca', 'idle', 'get_progress', { exercise_id: 'bench-press' }],
  ['mi progreso en dominadas este mes', 'idle', 'get_progress', { exercise_id: 'pull-up', period: 'month' }],
  ['cuál es mi récord en peso muerto', 'idle', 'get_progress', { exercise_id: 'deadlift' }],
  ['cómo voy', 'idle', 'get_progress', {}],
  ['cuántos entrenos llevo', 'idle', 'get_progress'],
  ['mi racha', 'idle', 'get_progress'],
  ['cómo voy con el pecho esta semana', 'idle', 'get_progress', { muscle: 'chest', period: 'week' }],
  // --- swap / add
  ['cámbiame este ejercicio', 'workout', 'reply:Alternativas'],
  ['cambiar ejercicio', 'workout', 'reply:Alternativas'],
  ['no puedo hacer este', 'workout', 'reply:Alternativas'],
  ['cámbialo por sentadilla goblet', 'workout', 'swap_exercise', { to_exercise_id: 'goblet-squat' }],
  ['cámbialo por otro', 'workout', 'swap_exercise', {}],
  ['añade dominadas', 'workout', 'add_exercise', { query: 'pull-up' }],
  ['agrega plancha al entreno', 'workout', 'add_exercise', { query: 'plank' }],
  ['añade sentadilla', 'workout', 'add_exercise', { query: 'back-squat' }],
  ['añade curl', 'workout', 'reply:¿Cuál de estos?'],
  ['añade dominadas', 'idle', 'reply:necesitas un entreno'],
  // --- settings
  ['cambia a libras', 'idle', 'set_setting', { key: 'unit', value: 'lb' }],
  ['usa kilos', 'idle', 'set_setting', { key: 'unit', value: 'kg' }],
  ['pon descanso de 2 minutos', 'idle', 'set_setting', { key: 'defaultRestSec', value: '120' }],
  ['configura el descanso en 90 segundos', 'idle', 'set_setting', { key: 'defaultRestSec', value: '90' }],
  ['desactiva los sonidos', 'idle', 'set_setting', { key: 'sounds', value: 'false' }],
  ['activa la vibración', 'idle', 'set_setting', { key: 'vibration', value: 'true' }],
  ['apaga la voz', 'idle', 'set_setting', { key: 'voiceAnnouncements', value: 'false' }],
  ['quita el descanso automático', 'idle', 'set_setting', { key: 'autoStartRest', value: 'false' }],
  // --- navigation
  ['ve a progreso', 'idle', 'navigate', { route: '/progress' }],
  ['abre rutinas', 'idle', 'navigate', { route: '/routines' }],
  ['llévame al perfil', 'idle', 'navigate', { route: '/profile' }],
  ['muéstrame los ejercicios', 'idle', 'navigate', { route: '/exercises' }],
  // --- coach / technique (offline answers)
  ['¿cómo se hace el press de banca?', 'idle', 'reply:'],
  ['cómo se hace', 'workout', 'reply:'],
  ['técnica', 'workout', 'reply:'],
  ['cuánto descanso debo tomar entre series', 'workout', 'reply:'],
  ['me duele el hombro', 'workout', 'reply:profesional'],
  ['tengo agujetas, ¿qué hago?', 'idle', 'reply:'],
  // --- small talk
  ['hola', 'idle', 'reply:Hola'],
  ['gracias', 'idle', 'reply:De nada'],
  ['ayuda', 'idle', 'reply:Puedo'],
  // --- falls through to the AI
  ['crea una rutina de pecho y tríceps', 'idle', null],
  ['explícame la periodización ondulante', 'idle', null],
  ['tengo 3 días para entrenar', 'idle', null],
  ['más peso', 'workout', null],
  ['cuál es la mejor dieta para ganar volumen y cómo la organizo durante toda la semana con mi trabajo', 'idle', null],
  ['', 'idle', null],
  ['   ', 'idle', null],
]

function setup(state: State) {
  resetStore()
  if (state === 'idle') seedPlan()
  else {
    startPlanWorkout()
    if (state === 'rest') useApp.getState().startRest(60)
  }
}

describe('local intent router — phrase table', () => {
  it('has at least 50 phrases', () => {
    expect(TABLE.length).toBeGreaterThanOrEqual(50)
  })

  for (const [phrase, state, expected, args] of TABLE) {
    it(`[${state}] «${phrase}» → ${expected ?? 'AI'}`, () => {
      setup(state)
      const r: LocalResult = handleLocally(phrase, {})
      if (expected === null) {
        expect(r.handled).toBe(false)
        return
      }
      expect(r.handled).toBe(true)
      if (!r.handled) return
      if (expected.startsWith('reply:')) {
        expect(r.actions).toHaveLength(0)
        const needle = expected.slice(6)
        expect(r.reply.length).toBeGreaterThan(0)
        if (needle) expect(r.reply).toContain(needle)
        return
      }
      expect(r.actions[0]?.name).toBe(expected)
      if (args) expect(r.actions[0].args).toMatchObject(args)
    })
  }
})

describe('local router — safety of destructive actions', () => {
  it('only a full phrase skips the confirmation for finishing', () => {
    setup('workout')
    const full = handleLocally('terminar entreno')
    const bare = handleLocally('terminar')
    expect(full.handled && full.actions[0].explicit).toBe(true)
    expect(bare.handled && bare.actions[0].explicit).toBeFalsy()
  })

  it('settings changes are explicit imperatives', () => {
    setup('idle')
    const r = handleLocally('cambia a libras')
    expect(r.handled && r.actions[0].explicit).toBe(true)
  })

  it('never turns questions or long chatter into sets', () => {
    setup('workout')
    expect(handleLocally('¿cuántas series hago de 10 reps?').handled).toBe(true) // coach answer, not log_set
    const r = handleLocally('¿cuántas series hago de 10 reps?')
    expect(r.handled && r.actions).toHaveLength(0)
    expect(handleLocally('hoy quiero hacer 3 series de 12 con mucho cuidado en la espalda baja').handled).toBe(false)
  })

  it('converts units for sets and body weight', () => {
    setup('workout')
    const r = handleLocally('registra mi peso 176 libras')
    expect(r.handled && r.actions[0].args.weight).toBeCloseTo(79.8, 0)
    const s = handleLocally('100 libras por 5')
    expect(s.handled && s.actions[0].args.weight).toBeCloseTo(45.5, 0)
  })
})

describe('local router — alternatives follow-up', () => {
  it('offers alternatives, then "la 2" swaps to the second', () => {
    setup('workout')
    const offer = handleLocally('cámbiame este ejercicio')
    expect(offer.handled && offer.reply).toContain('2.')
    const pick = handleLocally('la 2')
    expect(pick.handled && pick.actions[0].name).toBe('swap_exercise')
    // consumed
    expect(handleLocally('la 2').handled).toBe(false)
  })

  it('"añade curl" lists options and "el primero" adds it', () => {
    setup('workout')
    handleLocally('añade curl')
    const pick = handleLocally('el primero')
    expect(pick.handled && pick.actions[0].name).toBe('add_exercise')
  })

  it('a number without an offer is never a swap', () => {
    setup('workout')
    const r = handleLocally('2')
    expect(!r.handled || r.actions[0]?.name !== 'swap_exercise').toBe(true)
  })
})

describe('findDuration', () => {
  it.each([
    ['2 minutos', 120],
    ['90 segundos', 90],
    ['un minuto y medio', 90],
    ['dos minutos y medio', 150],
    ['1 minuto 30 segundos', 90],
    ['sesenta segundos', 60],
    ['nada', null],
  ])('%s → %s', (t, v) => expect(findDuration(t)).toBe(v))
})


describe('local router — equipment-aware swaps (bug seen live: squat → biceps curls)', () => {
  /** Start a workout and move to the first barbell exercise of the session. */
  function onBarbellExercise() {
    setup('workout')
    const s = useApp.getState().activeSession!
    const i = s.exercises.findIndex((e) => getExercise(e.exerciseId)?.equipment.includes('barbell'))
    expect(i).toBeGreaterThanOrEqual(0)
    useApp.getState().setCursor(i, 0)
    const cur = getExercise(getCursorInfo(useApp.getState().activeSession!).exercise!.exerciseId)!
    return cur
  }
  const offeredNames = (r: ReturnType<typeof handleLocally>) => (r.handled ? r.reply ?? '' : '')

  it('the exact live phrase offers same-muscle dumbbell alternatives, never unrelated exercises', () => {
    const cur = onBarbellExercise()
    const r = handleLocally('Me molesta el hombro con la barra, cámbiame este ejercicio por uno con mancuernas')
    expect(r.handled).toBe(true)
    const pick = handleLocally('la 1')
    expect(pick.handled && pick.actions[0].name).toBe('swap_exercise')
    const id = pick.handled ? (pick.actions[0].args.to_exercise_id as string) : ''
    const ex = getExercise(id)!
    expect(ex.equipment).toContain('dumbbell')
    expect(ex.equipment).not.toContain('barbell')
    expect(ex.primary).toBe(cur.primary)
    expect(offeredNames(r)).not.toMatch(/curl|apertura/i)
  })

  it('"por algo sin barra" excludes barbell options', () => {
    onBarbellExercise()
    const r = handleLocally('cámbialo por algo sin barra')
    expect(r.handled).toBe(true)
    const pick = handleLocally('la 1')
    const id = pick.handled ? (pick.actions[0].args.to_exercise_id as string) : ''
    expect(getExercise(id)?.equipment).not.toContain('barbell')
  })

  it('"no hay barra libre, cambia este ejercicio" offers alternatives without a barbell', () => {
    onBarbellExercise()
    const r = handleLocally('no hay barra libre, cambia este ejercicio')
    expect(r.handled && r.reply).toContain('Alternativas')
    const pick = handleLocally('la 1')
    const id = pick.handled ? (pick.actions[0].args.to_exercise_id as string) : ''
    expect(getExercise(id)?.equipment).not.toContain('barbell')
  })

  it('naming a concrete exercise still swaps directly', () => {
    onBarbellExercise()
    const r = handleLocally('cámbialo por sentadilla goblet')
    expect(r.handled && r.actions[0].args).toEqual({ to_exercise_id: 'goblet-squat' })
  })

  it.each([
    ['por uno con mancuernas', ['dumbbell'], []],
    ['algo sin barra', [], ['barbell']],
    ['no hay barra libre', [], ['barbell']],
    ['me molesta la barra', [], ['barbell']],
    ['la maquina esta ocupada', [], ['machine']],
    ['en polea', ['cable'], []],
    ['con peso corporal', ['bodyweight'], []],
    ['dame algo', [], []],
  ])('equipmentIntent(%s)', (text, want, avoid) => {
    const r = equipmentIntent(text)
    expect(r.want.sort()).toEqual([...want].sort())
    expect(r.avoid.sort()).toEqual([...avoid].sort())
  })
})

describe('local router — quick set phrases and the user\'s own routine', () => {
  it('"hice 12" logs reps with the planned weight; "misma" repeats; "agrega una serie" adds a set', () => {
    resetStore()
    startPlanWorkout()
    const r = handleLocally('hice 12')
    expect(r.handled && r.actions[0]).toMatchObject({ name: 'log_set', args: { reps: 12 } })
    const m = handleLocally('misma')
    expect(m.handled && m.actions[0].name).toBe('log_set')
    for (const t of ['agrega una serie', 'añade una serie más', 'una serie más']) {
      const a = handleLocally(t)
      expect(a.handled && a.actions[0].name, t).toBe('add_set')
    }
  })

  it('add_set adds one set to the exercise just trained', async () => {
    resetStore()
    startPlanWorkout()
    const { executeTool } = await import('./tools')
    const before = useApp.getState().activeSession!.exercises[0].sets.length
    const out = executeTool({ id: 'x', name: 'add_set', args: {} }, { origin: 'local' })
    expect(out.ok).toBe(true)
    expect(useApp.getState().activeSession!.exercises[0].sets.length).toBe(before + 1)
  })

  it('"mi rutina de pierna" / "hoy toca pierna" start the plan routine, not a new workout', async () => {
    resetStore()
    const { generatePlan } = await import('../planner')
    const { plan, routines } = generatePlan({ goal: 'muscle', level: 'intermediate', daysPerWeek: 6, equipment: 'gym' })
    useApp.getState().setPlan(plan, routines)
    const leg = routines.find((r) => /pierna/i.test(r.name))!
    for (const t of ['quiero hacer mi rutina de pierna', 'dame la rutina de pierna', 'hoy toca pierna']) {
      expect(localWorkoutCall(t), t).toBeNull()
      const r = handleLocally(t)
      expect(r.handled && r.actions[0], t).toMatchObject({ name: 'start_workout', args: { routine_id: leg.id } })
    }
    // a twist on it (time, place) is a new composed workout
    expect(localWorkoutCall('mi rutina de pierna en casa de 20 minutos')?.name).toBe('build_workout')
  })

  it('sports, sessions for later and changes the composer cannot apply go to the AI (strict); offline later = saved, not started', () => {
    resetStore()
    seedPlan()
    for (const t of ['hazme un entreno para natación', 'dame un entreno para tenis', 'entreno para nadadores 40 min', 'preparame algo para mañana de pierna', 'rutina de pierna. Cambio: algo más divertido']) {
      expect(localWorkoutCall(t), t).toBeNull()
    }
    expect(localWorkoutCall('preparame algo para mañana de pierna', false)?.args).toMatchObject({ start: false, save: true })
    expect(localWorkoutCall('entrenamiento enfocado a potencia de boxeo')?.name).toBe('build_workout')
    // understood changes stay local
    for (const c of ['sin barra', 'sin mancuernas', 'menos ejercicios', 'solo máquinas', '20 minutos']) expect(localWorkoutCall(`rutina de pierna. Cambio: ${c}`)?.name, c).toBe('build_workout')
    expect(unappliedChange('rutina de pierna. Cambio: algo más divertido')).toBe('algo más divertido')
    expect(unappliedChange('rutina de pierna. Cambio: sin barra')).toBeNull()
  })
})

