/**
 * "Pídele el entreno y te lo deja listo": build_workout tool, the local router's workout requests, instant voice logging
 * that starts the rest, and the AI / offline paths of runAgent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useApp, getExercise, selectRoutines, selectSessions } from '@/store/app'
import { focusOf } from '@/data/focus'
import { getCursorInfo } from '../workout/engine'
import { resetStore, seedPlan, startPlanWorkout, tool } from './testkit'
import { confirmPending, listPending } from './tools'
import { handleLocally, localWorkoutCall } from './local'
import { __resetAgentForTests, runAgent } from './run'

const st = () => useApp.getState()
const R = (o: { result: unknown }) => o.result as Record<string, any>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  resetStore()
  __resetAgentForTests()
  localStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('build_workout — local composer', () => {
  it('composes, starts and opens the workout when nothing is active', () => {
    st().updateProfile({ goal: 'muscle', level: 'intermediate', equipment: 'gym', onboarded: true })
    const navigate = vi.fn()
    const o = tool('build_workout', { request: 'entrenamiento enfocado a potencia de boxeo' }, { navigate })
    expect(o.ok).toBe(true)
    expect(o.pending).toBeUndefined()
    const s = st().activeSession!
    expect(s).not.toBeNull()
    expect(s.routineId).toBeNull() // transient: nothing added to the routines library
    expect(selectRoutines(st())).toHaveLength(0)
    expect(s.name).toMatch(/boxeo/i)
    expect(s.exercises.length).toBeGreaterThanOrEqual(5)
    expect(s.exercises.map((e) => focusOf(e.exerciseId))).toEqual(expect.arrayContaining(['power_lower', 'combat_rounds']))
    // sets are pre-created from the prescription
    expect(s.exercises.every((e) => e.sets.length === e.target.sets)).toBe(true)
    expect(navigate).toHaveBeenCalledWith('/workout')
    expect(R(o).started).toBe(true)
    expect(R(o).exercises.length).toBe(s.exercises.length)
    expect(o.summary).toMatch(/^Listo: «.+ · \d+ min», \d ejercicios\. Empiezas con .+\.$/)
    expect(JSON.stringify(o.result).length).toBeLessThan(1500)
  })

  it('uses the profile equipment (home → no machines or barbells)', () => {
    st().updateProfile({ goal: 'muscle', level: 'beginner', equipment: 'bodyweight', onboarded: true })
    tool('build_workout', { request: 'rutina rápida de pierna' })
    for (const e of st().activeSession!.exercises) {
      expect(getExercise(e.exerciseId)!.equipment.every((q) => ['bodyweight', 'pullup_bar', 'band'].includes(q)), e.exerciseId).toBe(true)
    }
  })

  it('asks before replacing an active workout, then saves the logged sets and starts the new one', () => {
    const old = startPlanWorkout()
    st().logSet({ weight: 50, reps: 10 })
    const o = tool('build_workout', { request: 'hazme un entreno de pierna' })
    expect(o.pending?.prompt).toMatch(/^¿Reemplazar el entreno en curso\?/)
    expect(o.pending?.prompt).toContain('1 serie')
    expect(st().activeSession!.id).toBe(old.id) // nothing changed yet
    const done = confirmPending(o.pending!.id)
    expect(done.ok).toBe(true)
    expect(R(done).replaced).toBe('saved')
    expect(selectSessions(st()).map((x) => x.id)).toContain(old.id)
    expect(st().activeSession!.id).not.toBe(old.id)
    expect(st().activeSession!.name).toMatch(/pierna/i)
  })

  it('a replace confirmation never applies to a different workout', () => {
    startPlanWorkout()
    const o = tool('build_workout', { request: 'hazme un entreno de pecho' })
    st().discardWorkout()
    st().startWorkout(null)
    const res = confirmPending(o.pending!.id)
    expect(res.ok).toBe(false)
    expect(R(res).code).toBe('expired')
  })

  it('start=false previews; save=true also stores a routine (never overwriting a name)', () => {
    seedPlan()
    const preview = tool('build_workout', { request: 'rutina de espalda', start: false })
    expect(preview.ok).toBe(true)
    expect(st().activeSession).toBeNull()
    expect(preview.summary).toMatch(/^Propuesta:/)
    const before = selectRoutines(st()).length
    const a = tool('build_workout', { request: 'rutina de espalda', save: true, name: 'Espalda express' })
    expect(selectRoutines(st()).length).toBe(before + 1)
    expect(st().activeSession!.routineId).toBe(R(a).routine_id)
    st().discardWorkout()
    tool('build_workout', { request: 'rutina de espalda', save: true, name: 'Espalda express' })
    expect(selectRoutines(st()).map((r) => r.name)).toEqual(expect.arrayContaining(['Espalda express', 'Espalda express (2)']))
  })

  it('needs a request', () => {
    const o = tool('build_workout', {})
    expect(o.ok).toBe(false)
    expect(R(o).error).toContain('request')
  })
})

describe('build_workout — AI-provided exercises', () => {
  it('resolves common names (es/en), keeps the order and the prescription', () => {
    st().updateProfile({ goal: 'strength', level: 'intermediate', equipment: 'gym', onboarded: true })
    const o = tool('build_workout', {
      request: 'potencia para boxeo',
      name: 'Potencia de boxeo',
      exercises: [
        { name_or_id: 'saltar la cuerda', seconds: 180, sets: 1 },
        { name_or_id: 'box jump', sets: 4, reps_min: 3, reps_max: 5, rest_sec: 90 },
        { name_or_id: 'lanzamiento rotacional con balón medicinal', sets: 3, reps_min: 5, reps_max: 6 },
        { name_or_id: 'landmine-punch-press', sets: 3, reps_min: 5, reps_max: 5 },
        { name_or_id: 'saco de boxeo', sets: 4, seconds: 180, rest_sec: 60 },
        { name_or_id: 'pallof press' },
      ],
    })
    expect(o.ok).toBe(true)
    const ex = st().activeSession!.exercises
    expect(ex.map((e) => e.exerciseId)).toEqual(['jump-rope', 'box-jump', 'medicine-ball-rotational-throw', 'landmine-punch-press', 'heavy-bag-rounds', 'pallof-press'])
    expect(ex[0].target).toMatchObject({ sets: 1, targetSeconds: 180 })
    expect(ex[1].target).toMatchObject({ sets: 4, repsMin: 3, repsMax: 5, restSec: 90 })
    expect(ex[4].target).toMatchObject({ sets: 4, targetSeconds: 180, restSec: 60 })
    // omitted values come from the planner prescription
    expect(ex[5].target.sets).toBeGreaterThanOrEqual(2)
    expect(st().activeSession!.name).toBe('Potencia de boxeo')
  })

  it('clamps values, swaps reps_min/reps_max, drops unknown names and swaps equipment the user lacks', () => {
    st().updateProfile({ goal: 'muscle', level: 'intermediate', equipment: 'home_dumbbells', onboarded: true })
    const o = tool('build_workout', {
      request: 'pierna en casa',
      exercises: [
        { name_or_id: 'sentadilla goblet', sets: 40, reps_min: 12, reps_max: 8, rest_sec: 5 },
        { name_or_id: 'prensa de piernas' }, // machine → replaced by a same-focus exercise
        { name_or_id: 'ejercicio inventado xyz' },
        { name_or_id: 'sentadilla goblet' }, // duplicate → replaced or dropped
        { name_or_id: 'plancha', seconds: 99999 },
      ],
    })
    expect(o.ok).toBe(true)
    const ex = st().activeSession!.exercises
    expect(ex[0].exerciseId).toBe('goblet-squat')
    expect(ex[0].target).toMatchObject({ sets: 10, repsMin: 8, repsMax: 12, restSec: 10 })
    for (const e of ex) {
      expect(getExercise(e.exerciseId)!.equipment.every((q) => ['dumbbell', 'bodyweight', 'band', 'bench', 'pullup_bar', 'kettlebell', 'jump_rope'].includes(q)), e.exerciseId).toBe(true)
    }
    expect(new Set(ex.map((e) => e.exerciseId)).size).toBe(ex.length)
    expect(ex.find((e) => e.exerciseId === 'plank')!.target.targetSeconds).toBe(3600)
    const notes = (R(o).notes as string[]).join(' ')
    expect(notes).toContain('ejercicio inventado xyz')
    expect(notes).toMatch(/Prensa/)
    expect(R(o).notes.length).toBeGreaterThanOrEqual(2)
  })

  it('falls back to the local composer when no name resolves', () => {
    const o = tool('build_workout', { request: 'pecho y tríceps', exercises: [{ name_or_id: 'zzqq' }, { name_or_id: 'qqzz' }] })
    expect(o.ok).toBe(true)
    expect(st().activeSession!.exercises.length).toBeGreaterThanOrEqual(3)
    expect((R(o).notes as string[]).join(' ')).toContain('biblioteca')
  })
})

describe('local router — workout requests', () => {
  const BUILD = [
    'hazme un entreno de potencia de boxeo',
    'entrenamiento enfocado a potencia de boxeo',
    'rutina rápida de pierna',
    'ármame una rutina de pecho y espalda',
    'quiero entrenar pierna',
    'dame un entreno full body de 30 minutos en casa',
    'pon un entreno de cardio sin equipo',
    'cardio sin equipo 20 min',
    'hazme un entreno',
    '¿me armas un entreno de glúteo?',
  ]
  for (const phrase of BUILD) {
    it(`«${phrase}» → build_workout (local, instant)`, () => {
      seedPlan()
      const r = handleLocally(phrase)
      expect(r.handled).toBe(true)
      if (!r.handled) return
      expect(r.actions).toHaveLength(1)
      expect(r.actions[0]).toMatchObject({ name: 'build_workout', args: { request: phrase } })
      expect(r.actions[0].explicit).toBeFalsy()
    })
  }

  const NOT_BUILD: [string, string | null][] = [
    ['crea una rutina de pecho y tríceps', null], // a saved routine → AI / create_routine
    ['ponme una rutina de piernas con sentadilla búlgara', null], // names an exercise → AI tailors it
    ['hazme una rutina de pierna, me duele la rodilla', 'reply:'], // injury → the local pain/safety answer, never the generic composer
    ['rutina de pierna sin saltos', null],
    ['qué rutina me toca', 'get_next_workout'],
    ['empieza la rutina', 'start_workout'],
    ['iniciar entreno libre', 'start_workout'],
    ['quiero entrenar', 'start_workout'],
  ]
  for (const [phrase, expected] of NOT_BUILD) {
    it(`«${phrase}» → ${expected ?? 'AI'}`, () => {
      seedPlan()
      const r = handleLocally(phrase)
      if (expected === null) expect(r.handled).toBe(false)
      else if (expected === 'reply:') expect(r.handled && r.actions.length === 0 && r.reply.length > 0).toBe(true)
      else expect(r.handled && r.actions[0]?.name).toBe(expected)
    })
  }

  it('during a workout only phrases that say "entreno/rutina" build a new one', () => {
    startPlanWorkout()
    expect(handleLocally('hazme un entreno de pierna')).toMatchObject({ handled: true, actions: [{ name: 'build_workout' }] })
    const add = handleLocally('ponme cardio')
    expect(add.handled && add.actions.some((a) => a.name === 'build_workout')).toBe(false)
  })

  it('a saved routine named in the text is started, not rebuilt', () => {
    const { routines } = seedPlan()
    st().upsertRoutine({ ...routines[0], name: 'Pierna pesada' })
    const r = handleLocally('quiero entrenar pierna pesada')
    expect(r.handled && r.actions[0].name).not.toBe('build_workout')
  })

  it('the offline path (strict=false) still builds requests that name exercises, never injuries', () => {
    seedPlan()
    expect(localWorkoutCall('ponme una rutina de piernas con sentadilla búlgara')).toBeNull()
    expect(localWorkoutCall('ponme una rutina de piernas con sentadilla búlgara', false)?.name).toBe('build_workout')
    expect(localWorkoutCall('hazme una rutina de pierna, me duele la rodilla', false)).toBeNull()
  })
})

describe('voice set logging is instant (local) and starts the rest', () => {
  const PHRASES: [string, Record<string, unknown>][] = [
    ['hice 8 repeticiones con 70 kilos', { weight: 70, reps: 8 }],
    ['8 con 70', { weight: 70, reps: 8 }],
    ['70 kilos 8 reps', { weight: 70, reps: 8 }],
    ['listo 10 reps', { reps: 10 }],
    ['hice ocho con setenta', { weight: 70, reps: 8 }],
  ]
  for (const [phrase, args] of PHRASES) {
    it(`«${phrase}» → log_set ${JSON.stringify(args)} with no AI call, rest running`, async () => {
      startPlanWorkout()
      const f = vi.fn()
      vi.stubGlobal('fetch', f)
      const local = handleLocally(phrase)
      expect(local.handled && local.actions.map((a) => a.name)).toEqual(['log_set'])
      if (local.handled) expect(local.actions[0].args).toEqual(args)
      const r = await runAgent({ text: phrase, source: 'voice' })
      expect(f).not.toHaveBeenCalled()
      expect(r).toMatchObject({ source: 'local', usedAI: false })
      const s = st().activeSession!
      const set = s.exercises[0].sets[0]
      expect(set).toMatchObject({ done: true, source: 'voice', ...(args.weight ? { weight: args.weight } : {}), reps: args.reps })
      expect(s.rest).toBeTruthy()
      expect(s.rest!.durationSec).toBe(s.exercises[0].target.restSec)
      expect(getCursorInfo(s).setNumber).toBe(2)
      expect(r.text).toMatch(/^Serie 1 · /)
    })
  }
})

describe('runAgent — workout requests', () => {
  function mockAI(replies: unknown[]) {
    const posts: any[] = []
    let i = 0
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => {
      if (init?.method === 'GET') return json({ enabled: true })
      posts.push(JSON.parse(String(init?.body)))
      return json({ message: { text: '', tool_calls: [], ...(replies[Math.min(i++, replies.length - 1)] as object) } })
    })
    vi.stubGlobal('fetch', f)
    return { f, posts }
  }

  it('a simple request is built locally: no AI call, the workout is running', async () => {
    seedPlan()
    const { f } = mockAI([{ text: 'no debería llamarse' }])
    const navigate = vi.fn()
    const r = await runAgent({ text: 'rutina rápida de pierna', navigate })
    expect(f).not.toHaveBeenCalled()
    expect(r.source).toBe('local')
    expect(r.text).toMatch(/^Listo: «Pierna/)
    expect(st().activeSession).not.toBeNull()
    expect(navigate).toHaveBeenCalledWith('/workout')
  })

  it('a tailored request goes to the AI; a successful build_workout ends the turn (one model call)', async () => {
    seedPlan()
    const { posts } = mockAI([
      {
        text: '',
        tool_calls: [
          {
            id: 'b1',
            name: 'build_workout',
            args: { request: 'pierna con sentadilla búlgara', exercises: [{ name_or_id: 'sentadilla búlgara' }, { name_or_id: 'peso muerto rumano' }, { name_or_id: 'curl femoral' }, { name_or_id: 'elevación de talones' }] },
          },
        ],
      },
      { text: 'no debería llegar aquí' },
    ])
    const r = await runAgent({ text: 'ponme una rutina de piernas con sentadilla búlgara' })
    expect(posts).toHaveLength(1)
    expect(r.source).toBe('ai')
    expect(r.text).toMatch(/^Listo:/)
    expect(st().activeSession!.exercises[0].exerciseId).toBe('bulgarian-split-squat')
    expect(r.tools.map((t) => t.name)).toEqual(['build_workout'])
  })

  it('over an active workout the AI call ends with the replace confirmation', async () => {
    startPlanWorkout()
    mockAI([{ text: '', tool_calls: [{ id: 'b1', name: 'build_workout', args: { request: 'algo de pierna con sentadilla búlgara' } }] }])
    const r = await runAgent({ text: 'cámbialo todo por una rutina de piernas con sentadilla búlgara' })
    expect(r.pending).toHaveLength(1)
    expect(r.pending[0].tool).toBe('build_workout')
    expect(listPending()).toHaveLength(1)
  })

  it('without AI (off, unavailable or failing) workout requests are still built locally', async () => {
    seedPlan()
    const off = await runAgent({ text: 'ponme una rutina de piernas con sentadilla búlgara', noAI: true })
    expect(off.source).toBe('local')
    expect(st().activeSession).not.toBeNull()
    st().discardWorkout()

    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })))
    const missing = await runAgent({ text: 'ponme una rutina de piernas con sentadilla búlgara' })
    expect(missing.source).toBe('local')
    expect(st().activeSession).not.toBeNull()
    st().discardWorkout()

    __resetAgentForTests()
    mockAI([])
    vi.stubGlobal('fetch', vi.fn(async (_u: unknown, init?: RequestInit) => (init?.method === 'GET' ? json({ enabled: true }) : json({ error: 'x' }, 500))))
    const failing = await runAgent({ text: 'ponme una rutina de piernas con sentadilla búlgara' })
    expect(failing.source).toBe('local')
    expect(st().activeSession).not.toBeNull()
  })
})
