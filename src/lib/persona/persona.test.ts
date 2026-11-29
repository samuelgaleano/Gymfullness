import { describe, expect, it } from 'vitest'
import { createPersona, lowerFirst, isEmptyLine, isSensitive, MOMENTS, pickSetMoment, resolveTone, seededRng, toSpeakable, variantCount, withPeriod, type Moment, type PersonaCtx } from './index'
import { createRotator } from './rotate'

const RICH: PersonaCtx = {
  name: 'Santi',
  exercise: 'Press de banca con mancuerna',
  label: '70 kg × 8',
  setNumber: 3,
  totalSets: 4,
  nextExercise: 'Remo con barra',
  from: 'Press de banca',
  sets: 18,
  minutes: 52,
  duration: '52 min',
  prs: 2,
  routine: 'Pecho y tríceps',
  exercises: 6,
  hour: 9,
  help: 'Puedo armarte un entreno.',
  detail: 'Peso 80 kg',
  cap: 40,
  restLabel: '1:30 min',
  short: false,
}

const EMOJI = /\p{Extended_Pictographic}/u
const MARKDOWN = /[*_`#>]/
const BAD_WORDS = /\b(mierda|put[oa]s?|joder|carajo|co[ñn]o|marica|pendej[oa]s?|idiota|imb[eé]cil|gord[oa]s?|flac[oa]s?|culo|sexy|verga)\b/i

/** Moments whose friend bank depends on context; each variant of it must still be ≥ 4. */
const CTX_VARIANTS: Partial<Record<Moment, PersonaCtx[]>> = {
  greeting: [{ hour: 8 }, { hour: 15 }, { hour: 21 }],
  ai_limit: [{ cap: 40, help: 'x' }, { help: 'x' }],
}

describe('persona banks', () => {
  it('every moment has at least 4 friend variants (per context flavor)', () => {
    for (const m of MOMENTS) {
      for (const ctx of CTX_VARIANTS[m] ?? [RICH]) {
        expect(variantCount(m, { ...RICH, ...ctx }), `${m} ${JSON.stringify(ctx)}`).toBeGreaterThanOrEqual(4)
      }
    }
  })

  it('never repeats the same line twice in a row over 200 draws, for every moment', () => {
    for (const m of MOMENTS) {
      const p = createPersona({ rng: seededRng(7) })
      let prev = ''
      for (let i = 0; i < 200; i++) {
        const l = p.line(m, RICH, 'friend')
        expect(l.text, `${m} #${i}`).not.toBe(prev)
        prev = l.text
      }
    }
  })

  it('actually rotates (uses most variants) and is deterministic with a seed', () => {
    const run = (seed: number) => {
      const p = createPersona({ rng: seededRng(seed) })
      return Array.from({ length: 40 }, () => p.line('set_logged', RICH, 'friend').text)
    }
    expect(run(42)).toEqual(run(42))
    expect(run(42)).not.toEqual(run(43))
    expect(new Set(run(42)).size).toBeGreaterThanOrEqual(6)
  })

  it('keeps the numbers of a set in the friend toasts', () => {
    const p = createPersona({ rng: seededRng(1) })
    for (const m of ['set_logged', 'set_logged_heavier', 'set_logged_more_reps', 'set_pr', 'last_set_of_exercise'] as const) {
      for (let i = 0; i < 30; i++) expect(p.line(m, RICH, 'friend').text, m).toContain('70 kg × 8')
    }
  })

  it('builds the label from raw numbers when none is given', () => {
    const p = createPersona({ rng: seededRng(1) })
    expect(p.line('set_logged', { weight: 62.5, reps: 8, unit: 'kg' }, 'friend').text).toContain('62,5 kg × 8')
    expect(p.line('set_logged', { reps: 12 }, 'friend').text).toContain('12 reps')
    expect(p.line('set_logged', { seconds: 45 }, 'friend').text).toContain('45 s')
  })

  it('exercise_start names the exercise with a funny cue', () => {
    const p = createPersona({ rng: seededRng(3) })
    const all = Array.from({ length: 60 }, () => p.line('exercise_start', RICH, 'friend').text)
    all.forEach((t) => expect(t).toMatch(/press de banca con mancuerna/i))
    expect(all.some((t) => /fallo neuronal/.test(t))).toBe(true)
  })

  it('the signature lines exist', () => {
    const p = createPersona({ rng: seededRng(5) })
    const texts = (m: Moment, n = 120) => new Set(Array.from({ length: n }, () => p.line(m, RICH, 'friend').text))
    expect([...texts('set_pr')].some((t) => t.startsWith('¡El diablo, chico, qué buena serie! ¡Récord!'))).toBe(true)
    expect([...texts('undo')]).toContain('Tranqui, parce, la borro.')
    expect([...texts('unknown_voice')].some((t) => t.startsWith('No te entendí bien, repítemelo'))).toBe(true)
    expect([...texts('plan_built')].some((t) => t.startsWith('Listo, te armé'))).toBe(true)
  })

  it('rest_done / next_exercise carry the next set info (display, spoken, notification)', () => {
    const p = createPersona({ rng: seededRng(9) })
    for (let i = 0; i < 20; i++) {
      const l = p.line('rest_done', { setNumber: 3, totalSets: 4 }, 'friend')
      expect(l.text).toMatch(/[Ss]erie 3 de 4/)
      expect(l.spoken).toMatch(/serie 3 de 4/i)
      expect(l.title).toBeTruthy()
      expect(l.body).toMatch(/[Ss]erie 3 de 4/)
      const n = p.line('next_exercise', { nextExercise: 'Remo', totalSets: 3 }, 'friend')
      expect(n.text).toMatch(/remo/i)
      const z = p.line('last_exercise', { nextExercise: 'Remo', totalSets: 3 }, 'friend')
      expect(z.text).toMatch(/remo/i)
    }
  })

  it('workout_done is a compact celebratory summary', () => {
    const p = createPersona({ rng: seededRng(2) })
    for (let i = 0; i < 30; i++) {
      const l = p.line('workout_done', RICH, 'friend')
      expect(l.text).toContain('18 series')
      expect(l.text).toContain('52 min')
      expect(l.text).toContain('2 récords')
      expect(l.spoken.length).toBeLessThan(l.text.length + 1)
    }
  })

  it('stays short: ≤ 2 short lines (≤ 150 chars) except the ones that carry the help text', () => {
    const p = createPersona({ rng: seededRng(11) })
    const HELPY = new Set<Moment>(['offline', 'ai_down', 'ai_off', 'ai_limit', 'hello', 'no_session'])
    for (const m of MOMENTS) {
      if (HELPY.has(m)) continue
      for (let i = 0; i < 40; i++) expect(p.line(m, RICH, 'friend').text.length, m).toBeLessThanOrEqual(150)
    }
  })

  it('friend lines are clean: no profanity, no body-shaming, no sexual words', () => {
    const p = createPersona({ rng: seededRng(13) })
    for (const m of MOMENTS) {
      for (let i = 0; i < 40; i++) expect(p.line(m, RICH, 'friend').text, m).not.toMatch(BAD_WORDS)
    }
  })
})

describe('placeholders are always filled', () => {
  const ctxs: PersonaCtx[] = [{}, RICH, { name: '   ', exercise: '', label: '', setNumber: Number.NaN, weight: Number.POSITIVE_INFINITY }, { reps: 0, weight: 0, seconds: 0 }, { detail: 'x', help: 'y' }]
  it('no undefined / NaN / null / braces / dangling separators, in both tones, for every moment', () => {
    for (const tone of ['friend', 'neutral'] as const) {
      const p = createPersona({ rng: seededRng(21) })
      for (const m of MOMENTS) {
        for (const ctx of ctxs) {
          for (let i = 0; i < 25; i++) {
            const l = p.line(m, ctx, tone)
            for (const t of [l.text, l.spoken, l.title ?? '', l.body ?? '']) {
              expect(t, `${tone} ${m} ${JSON.stringify(ctx)}`).not.toMatch(/undefined|NaN|\bnull\b|[{}]|\[object|\s{2,}|[·:,]\s*$/)
            }
          }
        }
      }
    }
  })
})

describe('spoken text', () => {
  it('has no emoji or markdown and speaks numbers and units', () => {
    const p = createPersona({ rng: seededRng(31) })
    for (const m of MOMENTS) {
      for (let i = 0; i < 40; i++) {
        const l = p.line(m, RICH, 'friend')
        expect(l.spoken, m).not.toMatch(EMOJI)
        expect(l.spoken, m).not.toMatch(MARKDOWN)
        expect(l.spoken, m).not.toMatch(/[×✓·«»]/)
        expect(l.spoken, m).not.toMatch(/\d\s*(kg|lb|s|min)\b/)
      }
    }
  })

  it('toSpeakable converts units and strips decoration', () => {
    expect(toSpeakable('¡Esa! 70 kg × 8 ✓')).toBe('¡Esa! 70 kilos por 8')
    expect(toSpeakable('155 lb × 5')).toBe('155 libras por 5')
    expect(toSpeakable('Descanso · 45 s')).toBe('Descanso, 45 segundos')
    expect(toSpeakable('**Listo** `ya` 🎉')).toBe('Listo ya')
    expect(toSpeakable('12 reps')).toBe('12 repeticiones')
  })

  it('the spoken PR line is short enough not to fight the beeps', () => {
    const p = createPersona({ rng: seededRng(8) })
    for (let i = 0; i < 40; i++) expect(p.line('set_pr', RICH, 'friend').spoken.length).toBeLessThan(110)
  })
})

describe('neutral tone = the previous plain copy', () => {
  const n = (m: Moment, ctx: PersonaCtx = RICH) => createPersona().line(m, ctx, 'neutral')
  it('set / record / undo / skip / swap / unknown', () => {
    expect(n('set_logged').text).toBe('Serie 3 · 70 kg × 8')
    expect(n('set_logged_heavier').text).toBe('Serie 3 · 70 kg × 8')
    expect(n('set_logged_more_reps').text).toBe('Serie 3 · 70 kg × 8')
    expect(n('last_set_of_exercise').text).toBe('Serie 3 · 70 kg × 8')
    expect(n('set_pr').text).toBe('Récord · Press de banca con mancuerna · 70 kg × 8')
    expect(n('undo').text).toBe('Serie deshecha')
    expect(n('skipped', {}).text).toBe('Ejercicio saltado')
    expect(n('skipped').text).toBe('Saltado: Press de banca con mancuerna')
    expect(n('swap_done', { exercise: 'Remo' }).text).toBe('Cambiado a Remo')
    expect(n('swap_done', { exercise: 'Remo', from: 'Press' }).text).toBe('Cambiado: Press → Remo')
    expect(n('unknown_voice').text).toBe('No te entendí. Prueba «80 por 10» o «siguiente».')
    expect(n('rest_skipped').text).toBe('Descanso omitido')
    expect(n('exercise_added', { exercise: 'Remo', short: true }).text).toBe('Remo añadido')
    expect(n('exercise_added', { exercise: 'Remo' }).text).toBe('Remo añadido al entreno')
  })
  it('rest end announcements (spoken, title and body)', () => {
    const a = n('rest_done', { setNumber: 3, totalSets: 4 })
    expect(a.text).toBe('Descanso terminado. Serie 3 de 4.')
    expect(a.title).toBe('Descanso terminado')
    expect(a.body).toBe('Serie 3 de 4.')
    const b = n('next_exercise', { nextExercise: 'Remo', totalSets: 3 })
    expect(b.text).toBe('Descanso terminado. Siguiente: Remo, serie 1 de 3.')
    expect(b.body).toBe('Siguiente: Remo, serie 1 de 3.')
    expect(n('rest_done', {}).text).toBe('Descanso terminado.')
  })
  it('summaries, greetings, errors', () => {
    expect(n('workout_done').text).toBe('18 series en 52 min. Buen trabajo.')
    expect(n('greeting', { hour: 8, name: 'Santi' }).text).toBe('Buenos días, Santi')
    expect(n('greeting', { hour: 14 }).text).toBe('Buenas tardes')
    expect(n('greeting', { hour: 22 }).text).toBe('Buenas noches')
    expect(n('offline', { help: 'H' }).text).toBe('No pude conectar con la IA; esto sí puedo hacer: H')
    expect(n('ai_down', { help: 'H' }).text).toBe('La IA no está activada en esta versión de la app. Esto sí puedo hacer: H')
    expect(n('ai_off', { help: 'H' }).text).toBe('Tienes la IA apagada en Ajustes. Esto sí puedo hacer: H')
    expect(n('ai_limit', { help: 'H', cap: 40 }).text).toBe('Hoy ya usaste tus 40 consultas con IA. Mañana vuelven. Mientras tanto: H')
    expect(n('ai_limit', { help: 'H' }).text).toBe('La IA llegó a su límite por ahora. Esto sí puedo hacer sin ella: H')
    expect(n('saved', { detail: 'Peso 80 kg' }).text).toBe('Guardado: Peso 80 kg.')
    expect(n('ok', { detail: 'Unidad kg' }).text).toBe('Listo: Unidad kg.')
    expect(n('no_session').text).toBe('No hay un entreno en curso. Empieza uno y dime tus series (por ejemplo «80 por 10»).')
    expect(n('hello').text).toBe('¡Hola! Dime «80 por 10» para registrar una serie o pregúntame lo que necesites.')
    expect(n('thanks').text).toBe('¡De nada! A darle.')
  })
  it('moments the plain voice never had are silent', () => {
    for (const m of ['workout_start', 'exercise_start', 'rest_ending'] as const) expect(isEmptyLine(n(m))).toBe(true)
    expect(isEmptyLine(n('rest_start', {}))).toBe(true)
    expect(n('rest_start', { restLabel: '1:30 min' }).text).toBe('Descanso de 1:30 min iniciado')
  })
  it('neutral is stable (no rotation)', () => {
    const p = createPersona({ rng: seededRng(1) })
    const set = new Set(Array.from({ length: 30 }, () => p.line('set_logged', RICH, 'neutral').text))
    expect(set.size).toBe(1)
  })
})

describe('safety: health topics bypass the persona', () => {
  const SENSITIVE = [
    'me duele la rodilla',
    'tengo un dolor fuerte en el hombro',
    'me lesioné la espalda',
    'siento mareo',
    'me desmayé en la serie',
    'dolor en el pecho',
    'me aprieta el pecho',
    'estoy embarazada',
    'posparto',
    'creo que tengo anorexia',
    'quiero dejar de comer para bajar',
    'me quiero morir',
    'quiero hacerme daño',
    'me falta el aire',
  ]
  it('isSensitive catches pain, injury, dizziness, chest, pregnancy, eating and self-harm text', () => {
    for (const t of SENSITIVE) expect(isSensitive(t), t).toBe(true)
    for (const t of ['hice 8 con 70', 'qué toca hoy', 'gracias', 'cambia este ejercicio', 'más peso']) expect(isSensitive(t), t).toBe(false)
  })
  it('a sensitive userText forces the plain copy for every moment, in friend tone', () => {
    const p = createPersona({ rng: seededRng(4) })
    for (const text of SENSITIVE) {
      for (const m of MOMENTS) {
        const friendish = p.line(m, { ...RICH, userText: text }, 'friend')
        const plain = createPersona().line(m, { ...RICH, userText: text }, 'neutral')
        expect(friendish, `${m} / ${text}`).toEqual(plain)
        expect(friendish.text).not.toMatch(/parce|parcero|mi llave|jeje|uff|chévere|bacano|diablo/i)
      }
    }
  })
  it('serious: true (blocking errors, lost data) also forces the plain copy', () => {
    const p = createPersona({ rng: seededRng(4) })
    for (const m of MOMENTS) expect(p.line(m, { ...RICH, serious: true }, 'friend')).toEqual(createPersona().line(m, { ...RICH, serious: true }, 'neutral'))
  })
})

describe('helpers', () => {
  it('resolveTone: friend unless explicitly neutral', () => {
    expect(resolveTone(undefined)).toBe('friend')
    expect(resolveTone(null)).toBe('friend')
    expect(resolveTone('whatever')).toBe('friend')
    expect(resolveTone(42)).toBe('friend')
    expect(resolveTone('friend')).toBe('friend')
    expect(resolveTone('neutral')).toBe('neutral')
  })
  it('pickSetMoment priority: PR > last set > heavier > more reps > generic', () => {
    expect(pickSetMoment({ isPR: true, exerciseCompleted: true, heavier: true })).toBe('set_pr')
    expect(pickSetMoment({ exerciseCompleted: true, heavier: true })).toBe('last_set_of_exercise')
    expect(pickSetMoment({ heavier: true, moreReps: true })).toBe('set_logged_heavier')
    expect(pickSetMoment({ moreReps: true })).toBe('set_logged_more_reps')
    expect(pickSetMoment({})).toBe('set_logged')
  })
  it('withPeriod only adds a missing final period', () => {
    expect(withPeriod('Serie deshecha')).toBe('Serie deshecha.')
    expect(withPeriod('¡Esa! 70 kg × 8 ✓')).toBe('¡Esa! 70 kg × 8 ✓')
    expect(withPeriod('Hecho.')).toBe('Hecho.')
    expect(withPeriod('')).toBe('')
  })
  it('rotator never returns the previous index and stays in range (even with extreme rng values)', () => {
    for (const r of [() => 0, () => 0.999999, seededRng(1)]) {
      const rot = createRotator(r)
      let prev = -1
      for (let i = 0; i < 100; i++) {
        const k = rot.pick('k', 5)
        expect(k).toBeGreaterThanOrEqual(0)
        expect(k).toBeLessThan(5)
        expect(k).not.toBe(prev)
        prev = k
      }
    }
    expect(createRotator().pick('x', 1)).toBe(0)
  })
})

describe('persona review fixes', () => {
  const friendTexts = (m: Moment, ctx: PersonaCtx = RICH): string[] => {
    const p = createPersona({ rng: seededRng(11) })
    return Array.from({ length: variantCount(m, ctx) * 6 }, () => p.line(m, ctx, 'friend').text)
  }

  it('no greeting variant collides with the Home eyebrow "Hoy toca"', () => {
    for (const hour of [8, 15, 21]) friendTexts('greeting', { name: 'Ana', hour }).forEach((t) => expect(t).not.toContain('Hoy toca'))
  })

  it('exercise names are lower-cased mid-sentence, proper names stay', () => {
    expect(lowerFirst('Press de banca')).toBe('press de banca')
    expect(lowerFirst('Pallof press')).toBe('Pallof press')
    expect(lowerFirst('RDL con barra')).toBe('RDL con barra')
    friendTexts('swap_done', { exercise: 'Plancha' }).forEach((t) => expect(t).not.toMatch(/(?:Cambiamos a|ahora|con) Plancha/))
  })

  it('last_set_of_exercise has no gender-agreement slips', () => {
    friendTexts('last_set_of_exercise', { exercise: 'Sentadilla', label: '80 kg × 8' }).forEach((t) => expect(t).not.toMatch(/cerrado|listo sentadilla/i))
  })

  it('a dash label is treated as empty', () => {
    friendTexts('set_logged', { label: '–' }).forEach((t) => expect(t).not.toContain('–'))
  })

  it('rest_ending does not repeat the rest_done vocabulary', () => {
    friendTexts('rest_ending', {}).forEach((t) => expect(t).not.toMatch(/a la carga|ya toca|ya casi/i))
  })

  it('workout_done: records are always spoken, celebratory "misión cumplida" needs sets', () => {
    const withPrs = createPersona({ rng: seededRng(2) })
    for (let i = 0; i < 40; i++) expect(withPrs.line('workout_done', { sets: 10, prs: 2 }, 'friend').spoken).toMatch(/2 récords/)
    friendTexts('workout_done', {}).forEach((t) => expect(t).not.toContain('Misión cumplida'))
  })

  it('at most 40% of the variants in a spoken bank carry a nickname', () => {
    const NICK = /\b(parce|parcero|mi llave|bacano)\b/i
    for (const m of ['set_logged', 'set_logged_heavier', 'set_logged_more_reps', 'rest_done', 'rest_ending', 'rest_start'] as Moment[]) {
      const p = createPersona({ rng: seededRng(4) })
      const seen = new Set<string>()
      for (let i = 0; i < variantCount(m, RICH) * 8; i++) seen.add(p.line(m, RICH, 'friend').text)
      const share = [...seen].filter((t) => NICK.test(t)).length / seen.size
      expect(share, m).toBeLessThanOrEqual(0.4)
    }
  })

  it('spoken text maps an ellipsis to a comma, never a double period', () => {
    expect(toSpeakable('Sigue press… ¡al fallo!')).toBe('Sigue press, ¡al fallo!')
    expect(toSpeakable('Respira…')).toBe('Respira.')
  })

  it.each([
    'siento un pinchazo en el codo',
    'tengo un tirón',
    'me tronó la rodilla',
    'me quema el hombro',
    'se me durmió el brazo',
    'siento hormigueo',
    'tengo náuseas',
    'tengo la presión alta',
    'tengo diabetes',
    'me torcí el tobillo',
    'me quebré el dedo',
    'tengo molestia en el hombro',
    'me siento débil',
    'me siento mal',
    'quiero ayunar 3 días',
    'estoy deprimido',
    'no aguanto más',
    'ya no quiero seguir viviendo',
    'me odio',
  ])('sensitive: %s', (t) => expect(isSensitive(t)).toBe(true))

  it.each(['80 por 10', 'sube 5 kilos', 'cuánto descanso entre series', 'me siento bien', 'quiero un entreno de pierna'])('not sensitive: %s', (t) => expect(isSensitive(t)).toBe(false))
})
