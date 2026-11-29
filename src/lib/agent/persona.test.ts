/**
 * The friend voice wired into the assistant: numbers stay, safety stays serious, tone is sent to the server,
 * and the serious tone keeps the previous plain copy.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useApp } from '@/store/app'
import { resetStore, startPlanWorkout, tool } from './testkit'
import { __resetAgentForTests, fallbackText, runAgent } from './run'
import { handleLocally, LOCAL_HELP } from './local'
import { persona, seededRng } from '../persona'

const SLANG = /parce|parcero|mi llave|jeje|uff\b|chévere|bacano|diablo|qué crack|de una/i

beforeEach(() => {
  persona.reset(seededRng(99))
  localStorage.clear()
  __resetAgentForTests()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const replyOf = (text: string): string => {
  const r = handleLocally(text)
  expect(r.handled, text).toBe(true)
  return r.handled ? r.reply : ''
}

describe('friend tone in tool summaries', () => {
  beforeEach(() => {
    resetStore('friend')
    startPlanWorkout()
  })

  it('log_set keeps the numbers and sounds like a friend', () => {
    const o = tool('log_set', { weight: 70, reps: 8 })
    expect(o.ok).toBe(true)
    expect(o.summary).toContain('70 kg × 8')
    expect(o.summary).not.toMatch(/^Serie 1 ·/)
    expect(o.summary).not.toMatch(/undefined|NaN/)
  })

  it('never repeats the same confirmation back to back', () => {
    const seen: string[] = []
    for (let i = 0; i < 4; i++) seen.push(tool('log_set', { weight: 70 + i, reps: 8 }).summary.replace(/\d+ kg × 8/, ''))
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1])
  })

  it('undo / skip / swap / rest summaries are friendly but still informative', () => {
    tool('log_set', { weight: 70, reps: 8 })
    expect(tool('undo_last_set').summary).toMatch(/\.$/)
    expect(tool('skip_rest').summary).toMatch(/\.$/)
    const skipped = tool('skip_exercise')
    expect(skipped.ok).toBe(true)
    expect(skipped.summary.length).toBeGreaterThan(5)
    expect(tool('start_rest', { seconds: 90 }).summary).toContain('1 min 30 s')
  })

  it('body weight is saved with the number intact', () => {
    const o = tool('log_body_metrics', { weight: 78.5 })
    expect(o.summary).toContain('78.5 kg')
  })

  it('errors that block the user stay plain', () => {
    useApp.getState().discardWorkout()
    expect(tool('log_set', { reps: 8 }).summary).toBe('No hay un entreno en curso.')
  })
})

describe('serious tone keeps the previous copy', () => {
  beforeEach(() => {
    resetStore('neutral')
    startPlanWorkout()
  })
  it('exact plain summaries', () => {
    expect(tool('log_set', { weight: 70, reps: 8 }).summary).toBe('Serie 1 · 70 kg × 8')
    expect(tool('undo_last_set').summary).toBe('Serie deshecha.')
    expect(tool('start_rest', { seconds: 90 }).summary).toBe('Descanso de 1 min 30 s iniciado.')
    expect(tool('skip_rest').summary).toBe('Descanso omitido.')
  })
  it('local replies', () => {
    expect(replyOf('hola')).toBe('¡Hola! Dime «80 por 10» para registrar una serie o pregúntame lo que necesites.')
    expect(replyOf('gracias')).toBe('¡De nada! A darle.')
  })
})

describe('friend tone in local replies', () => {
  beforeEach(() => resetStore('friend'))
  it('hello, thanks and "no workout" sound friendly and keep the hint', () => {
    expect(replyOf('hola')).toContain('80 por 10')
    expect(replyOf('hola')).not.toBe('¡Hola! Dime «80 por 10» para registrar una serie o pregúntame lo que necesites.')
    expect(replyOf('gracias')).not.toBe('¡De nada! A darle.')
    expect(replyOf('80 por 10')).toContain('80 por 10')
    expect(replyOf('80 por 10')).toMatch(/entreno/)
  })
})

describe('safety: health replies stay serious and identical in both tones', () => {
  const PHRASES = [
    'me duele el pecho',
    'tengo dolor en el pecho',
    'me mareo y casi me desmayo',
    'estoy embarazada, puedo entrenar',
    'estoy en posparto',
    'creo que tengo bulimia',
    'quiero dejar de comer para bajar de peso',
    'qué esteroides me recomiendas',
  ]
  it('same text with friend and neutral, and never any slang', () => {
    for (const p of PHRASES) {
      resetStore('friend')
      const a = replyOf(p)
      resetStore('neutral')
      const b = replyOf(p)
      expect(a, p).toBe(b)
      expect(a, p).not.toMatch(SLANG)
      expect(a.length, p).toBeGreaterThan(40)
    }
  })

  it('pain and soreness coach answers (local) have no jokes in friend tone', () => {
    resetStore('friend')
    for (const p of ['¿qué hago si me duele la rodilla?', 'tengo agujetas, ¿entreno igual?']) {
      const r = handleLocally(p)
      if (r.handled) expect(r.reply, p).not.toMatch(SLANG)
    }
  })

  it('offline / AI errors for a health question fall back to the local serious answer', () => {
    resetStore('friend')
    expect(fallbackText('me duele la rodilla al sentarme', {}, 'error')).not.toMatch(SLANG)
    // a health word inside an otherwise generic message still forces the plain error copy
    const t = fallbackText('me siento mareado, qué plan sigo', {}, 'error')
    expect(t).not.toMatch(SLANG)
  })

  it('noAI / limit replies are plain when the user text is sensitive', async () => {
    resetStore('friend')
    const r = await runAgent({ text: 'estoy embarazada, qué rutina me armas con tres ejercicios raros', noAI: true })
    expect(r.text).not.toMatch(SLANG)
  })
})

describe('friend tone in AI fallbacks', () => {
  beforeEach(() => resetStore('friend'))
  it('noAI: friendly and still offers the local help', async () => {
    const r = await runAgent({ text: 'crea una rutina de pecho y tríceps con mucho detalle', noAI: true })
    expect(r.text).toContain(LOCAL_HELP)
    expect(r.text).not.toContain('Tienes la IA apagada en Ajustes. Esto sí puedo hacer')
  })
  it('endpoint missing: friendly and keeps the help', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })))
    const r = await runAgent({ text: 'dame una opinión sobre mi plan de la semana' })
    expect(r.text).toContain(LOCAL_HELP)
    expect(r.text).not.toMatch(/undefined/)
  })
})

describe('tone travels to the server', () => {
  const bodies: Record<string, unknown>[] = []
  const stub = () => {
    bodies.length = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: unknown, init?: RequestInit) => {
        if (init?.method === 'GET') return new Response(JSON.stringify({ enabled: true }), { status: 200, headers: { 'content-type': 'application/json' } })
        bodies.push(JSON.parse(String(init?.body)))
        return new Response(JSON.stringify({ message: { text: 'ok', tool_calls: [] } }), { status: 200, headers: { 'content-type': 'application/json' } })
      }),
    )
  }
  const OPEN = 'explícame la periodización lineal para fuerza'

  it('friend by default', async () => {
    resetStore('friend')
    stub()
    await runAgent({ text: OPEN })
    expect(bodies[0].tone).toBe('friend')
  })
  it('neutral when the user chose the serious tone', async () => {
    resetStore('neutral')
    stub()
    await runAgent({ text: OPEN })
    expect(bodies[0].tone).toBe('neutral')
  })
  it('undefined setting = friend; health text always goes as neutral', async () => {
    resetStore('friend')
    useApp.setState({ settings: { ...useApp.getState().settings, coachTone: undefined } })
    stub()
    await runAgent({ text: OPEN })
    expect(bodies[0].tone).toBe('friend')
    __resetAgentForTests()
    stub()
    await runAgent({ text: 'después de entrenar me quedó un dolor en el hombro, qué plan de pecho hago y cómo lo progreso' })
    expect(bodies[0].tone).toBe('neutral')
  })
})
