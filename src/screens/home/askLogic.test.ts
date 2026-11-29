/** Home composer: request → preview (nothing starts) → Empezar / Guardar / Cambiar algo. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useApp, selectRoutines } from '@/store/app'
import { __resetAgentForTests } from '@/lib/agent/run'
import { resetStore, seedPlan } from '@/lib/agent/testkit'
import { askForWorkout, doseLabel, refineRequest, savePreview, startPreview, type WorkoutPreview } from './askLogic'

const st = () => useApp.getState()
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

function mockAI(replies: unknown[]) {
  const posts: unknown[] = []
  let i = 0
  const f = vi.fn(async (_u: unknown, init?: RequestInit) => {
    if (init?.method === 'GET') return json({ enabled: true })
    posts.push(JSON.parse(String(init?.body)))
    return json({ message: { text: '', tool_calls: [], ...(replies[Math.min(i++, replies.length - 1)] as object) } })
  })
  vi.stubGlobal('fetch', f)
  return { f, posts }
}

async function preview(text: string): Promise<WorkoutPreview> {
  const out = await askForWorkout(text, { navigate: vi.fn() })
  if (out.kind !== 'preview') throw new Error(`expected a preview, got: ${out.text}`)
  return out.preview
}

describe('askForWorkout — local composer (instant, offline)', () => {
  it('"entrenamiento enfocado a potencia de boxeo" → a preview, with no AI call and nothing started', async () => {
    seedPlan()
    const { f } = mockAI([{ text: 'no debería llamarse' }])
    const p = await preview('entrenamiento enfocado a potencia de boxeo')
    expect(f).not.toHaveBeenCalled()
    expect(p.via).toBe('local')
    expect(p.name).toMatch(/boxeo/i)
    expect(p.items.length).toBeGreaterThanOrEqual(4)
    expect(p.items.every((it) => it.name && it.dose)).toBe(true)
    expect(p.minutes).toBeGreaterThan(10)
    expect(st().activeSession).toBeNull()
  })

  it('"Empezar" starts exactly the previewed plan and opens the workout', async () => {
    seedPlan()
    const p = await preview('pierna rápida de 30 minutos')
    const navigate = vi.fn()
    const out = await startPreview(p, navigate)
    expect(out.ok).toBe(true)
    expect(navigate).toHaveBeenCalledWith('/workout')
    const s = st().activeSession!
    expect(s.exercises.map((e) => e.exerciseId)).toEqual(p.items.map((it) => it.exerciseId))
    expect(s.routineId).toBeNull()
    expect(selectRoutines(st()).some((r) => r.name === p.name)).toBe(false)
  })

  it('"Guardar como rutina" stores it without starting; "Empezar" then starts that routine', async () => {
    seedPlan()
    const p = await preview('full body en casa sin equipo')
    const before = selectRoutines(st()).length
    const r = await savePreview(p)
    expect(r.ok).toBe(true)
    expect(selectRoutines(st())).toHaveLength(before + 1)
    expect(st().activeSession).toBeNull()
    await startPreview(p, vi.fn(), r.routineId)
    expect(st().activeSession?.routineId).toBe(r.routineId)
    expect(selectRoutines(st())).toHaveLength(before + 1)
  })

  it('"Cambiar algo" refines the same request', async () => {
    seedPlan()
    const p = await preview('pierna de 45 minutos')
    const shorter = await preview(refineRequest(p.request, '20 minutos'))
    expect(shorter.minutes).toBeLessThan(p.minutes)
    expect(refineRequest('potencia de boxeo.', 'sin barra')).toBe('potencia de boxeo. Cambio: sin barra')
    expect(refineRequest('', 'pierna')).toBe('pierna')
  })
})

describe('askForWorkout — "Cambiar algo"', () => {
  it('a change the composer understands gives a different plan; one it cannot apply never returns the same plan', async () => {
    seedPlan()
    const p = await preview('rutina de pierna')
    const noBar = await preview(refineRequest(p.request, 'sin barra'))
    expect(noBar.items.map((i) => i.exerciseId)).not.toEqual(p.items.map((i) => i.exerciseId))
    const out = await askForWorkout(refineRequest(p.request, 'algo más divertido'), { navigate: vi.fn(), noAI: true })
    expect(out.kind).toBe('reply')
    if (out.kind === 'reply') expect(out.text).toMatch(/No supe aplicar/)
  })
})

describe('askForWorkout — through the agent', () => {
  it('a tailored request: the model\'s build_workout becomes a preview (start=false), Empezar starts it', async () => {
    seedPlan()
    const { posts } = mockAI([
      {
        tool_calls: [
          {
            id: 'b1',
            name: 'build_workout',
            args: { request: 'pierna con sentadilla búlgara', exercises: [{ name_or_id: 'sentadilla búlgara', sets: 4 }, { name_or_id: 'peso muerto rumano' }, { name_or_id: 'curl femoral' }], start: true, save: true },
          },
        ],
      },
    ])
    const before = selectRoutines(st()).length
    const navigate = vi.fn()
    const out = await askForWorkout('pierna con sentadilla búlgara y algo de femoral', { navigate })
    expect(posts).toHaveLength(1)
    expect(out.kind).toBe('preview')
    if (out.kind !== 'preview') return
    expect(out.preview.via).toBe('ai')
    expect(out.preview.items).toHaveLength(3)
    expect(out.preview.items[0].dose).toMatch(/^4 × /)
    // nothing started, nothing saved, no navigation yet
    expect(st().activeSession).toBeNull()
    expect(selectRoutines(st())).toHaveLength(before)
    expect(navigate).not.toHaveBeenCalled()
    await startPreview(out.preview, navigate)
    expect(st().activeSession!.exercises.map((e) => e.exerciseId)).toEqual(out.preview.items.map((it) => it.exerciseId))
    expect(navigate).toHaveBeenCalledWith('/workout')
  })

  it('AI unavailable: a workout request is still previewed by the composer', async () => {
    seedPlan()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })))
    const out = await askForWorkout('pierna con sentadilla búlgara', { navigate: vi.fn() })
    expect(out.kind).toBe('preview')
    expect(st().activeSession).toBeNull()
  })

  it('anything else gets the agent answer (no preview)', async () => {
    seedPlan()
    const out = await askForWorkout('¿cómo respiro en la sentadilla?', { navigate: vi.fn(), noAI: true })
    expect(out.kind).toBe('reply')
    if (out.kind === 'reply') expect(out.text.length).toBeGreaterThan(10)
    expect(st().activeSession).toBeNull()
  })

  it('"empieza mi rutina de hoy" starts the plan routine (the agent acts, nothing to preview)', async () => {
    seedPlan()
    const navigate = vi.fn()
    const out = await askForWorkout('empieza mi rutina de hoy', { navigate, noAI: true })
    expect(out.kind).toBe('reply')
    if (out.kind === 'reply') expect(out.navigated).toBe(true)
    expect(st().activeSession?.routineId).toBeTruthy()
    expect(navigate).toHaveBeenCalledWith('/workout')
  })
})

describe('doseLabel', () => {
  it('formats reps, ranges and time', () => {
    expect(doseLabel({ sets: 3, repsMin: 8, repsMax: 12 })).toBe('3 × 8–12')
    expect(doseLabel({ sets: 4, repsMin: 5, repsMax: 5 })).toBe('4 × 5')
    expect(doseLabel({ sets: 3, repsMin: 0, repsMax: 0, targetSeconds: 40 })).toBe('3 × 40 s')
    expect(doseLabel({ sets: 1, repsMin: 0, repsMax: 0, targetSeconds: 300 })).toBe('1 × 5 min')
  })
})
