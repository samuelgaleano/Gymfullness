/**
 * Phrase banks. `friend` = a gym buddy from Colombia/LatAm (tuteo, light slang, soft humor, short lines);
 * `neutral` = the previous plain Spanish copy, unchanged, so behavior stays identical when the user
 * picks the serious tone.
 *
 * Rules for every friend line: ≤ 2 short lines, no profanity / insults / body-shaming, nothing sexual,
 * must read well with an EMPTY context (no "undefined"), and never jokes about health.
 */
import type { Moment, Variant } from './types'

/** Context with fallbacks already applied. */
export interface R {
  /** Name or a friendly nickname. */
  nick: string
  hasName: boolean
  ex: string
  /** `ex` with a lower-case first letter, for the middle of a sentence. */
  exl: string
  /** `next` lower-cased the same way. */
  nextl: string
  label: string
  n: number | null
  total: number | null
  next: string
  from: string
  sets: number | null
  minutes: number | null
  prs: number
  routine: string
  count: number | null
  hour: number
  help: string
  detail: string
  cap: number | null
  restLabel: string
  seconds: number | null
  short: boolean
  duration: string
}

export interface Bank {
  friend: (r: R) => Variant[]
  neutral: (r: R) => Variant
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** '3 series · 42 min · 2 récords' (only what is known). */
function summaryBits(r: R): string {
  const bits: string[] = []
  if (r.sets !== null) bits.push(plural(r.sets, 'serie', 'series'))
  if (r.minutes !== null) bits.push(`${r.minutes} min`)
  if (r.prs > 0) bits.push(plural(r.prs, 'récord', 'récords'))
  return bits.join(' · ')
}

const setOf = (r: R): string => (r.n !== null && r.total !== null ? `serie ${r.n} de ${r.total}` : r.n !== null ? `serie ${r.n}` : 'la siguiente serie')
const withLabel = (r: R, head: string, tail = '✓') => `${head}${r.label ? ` ${r.label}` : ''}${r.label && tail ? ` ${tail}` : ''}`

/* ---------------------------------------------------------------- greeting */

const period = (h: number): 'morning' | 'afternoon' | 'evening' => (h < 12 ? 'morning' : h < 19 ? 'afternoon' : 'evening')

const GREETING_FRIEND = {
  morning: (r: R): Variant[] => [
    `¡Buenos días, ${r.nick}!`,
    `¡Quiubo, ${r.nick}! Buen día para entrenar.`,
    `Buenas, ${r.nick}. ¿Listo para entrenar?`,
    `¡Arriba, ${r.nick}! A darle con calma.`,
    `¡Qué bueno verte, ${r.nick}! Buenos días.`,
    `Buenos días, ${r.nick}. Con calma, pero con ganas.`,
  ],
  afternoon: (r: R): Variant[] => [
    `¡Buenas tardes, ${r.nick}!`,
    `¡Quiubo, ${r.nick}! ¿Cómo va el día?`,
    `Buenas, ${r.nick}. ¿Nos damos un entrenito?`,
    `¡Ey, ${r.nick}! La tarde está para entrenar.`,
    `¡Qué más, ${r.nick}! Buenas tardes.`,
    `Buenas tardes, ${r.nick}. ¿Entrenamos hoy?`,
  ],
  evening: (r: R): Variant[] => [
    `¡Buenas noches, ${r.nick}!`,
    `¡Quiubo, ${r.nick}! Cerrando el día con todo.`,
    `Buenas, ${r.nick}. ¿Cerramos el día con una buena sesión?`,
    `¡Ey, ${r.nick}! Todavía hay tiempo de darle.`,
    `¡Qué más, ${r.nick}! Buenas noches.`,
    `Buenas noches, ${r.nick}. Sin afán, pero con ganas.`,
  ],
}

const GREETING_NEUTRAL = { morning: 'Buenos días', afternoon: 'Buenas tardes', evening: 'Buenas noches' }

/* ---------------------------------------------------------------- banks */

export const BANKS: Record<Moment, Bank> = {
  greeting: {
    friend: (r) => GREETING_FRIEND[period(r.hour)](r),
    neutral: (r) => `${GREETING_NEUTRAL[period(r.hour)]}${r.hasName ? `, ${r.nick}` : ''}`,
  },

  hello: {
    friend: () => [
      '¡Quiubo, parce! Dime «80 por 10» y la anoto, o pregúntame lo que quieras.',
      '¡Ey, mi llave! Dime «80 por 10» para anotar una serie o pregúntame lo que necesites.',
      '¡Buenas! Aquí estoy. Dime «80 por 10» o suéltame tu duda.',
      '¡Hola, parcero! Te ayudo con tus series, el descanso o lo que se te ocurra.',
      '¡Qué más! Dime tus series («80 por 10») o pregúntame lo que quieras.',
      '¡Dale, aquí estoy! Anota con «80 por 10» o pregúntame lo que necesites.',
    ],
    neutral: () => '¡Hola! Dime «80 por 10» para registrar una serie o pregúntame lo que necesites.',
  },

  thanks: {
    friend: () => ['¡Con gusto, parce! A darle.', '¡Para eso estoy, mi llave!', '¡De una! Sigamos.', 'Nada, parcero. ¡Vamos con toda!', '¡Un placer! Dale que dale.', 'Tranquilo, para eso estamos. ¡Sigue así!'],
    neutral: () => '¡De nada! A darle.',
  },

  workout_start: {
    friend: (r) => [
      `¡Vamos con todo, ${r.nick}!`,
      r.routine ? `Hoy toca ${r.routine}. ¡A darle, parce!` : 'Hoy toca entrenar. ¡A darle, parce!',
      'Calienta bien y arrancamos, ¿listo?',
      '¡Llegó la hora, mi llave! Vamos con ganas.',
      `Bacano verte por aquí, ${r.nick}. Primero a calentar.`,
      '¡Dale que dale! Con buena técnica y buena energía.',
      'Hoy se entrena bonito. ¡Arrancamos!',
    ],
    neutral: () => '',
  },

  exercise_start: {
    friend: (r) => [
      `Sigue ${r.exl}… ¡al fallo neuronal, jeje!`,
      `Ahora toca ${r.exl}. Cabeza fría, músculo caliente.`,
      `${r.ex}, mi llave. Con ganas, pero con técnica.`,
      `Vamos con ${r.exl}. Que el pump te acompañe, parce.`,
      `Llegó el momento de ${r.exl}. ¡Uff, qué ganas!`,
      `${r.ex} al ataque. Pero bonito, ¿oíste?`,
      `Ahora ${r.exl}. Respira, aprieta y disfruta, jeje.`,
    ],
    neutral: () => '',
  },

  set_logged: {
    friend: (r) => [
      withLabel(r, '¡Esa!'),
      withLabel(r, 'Buena,'),
      withLabel(r, '¡Dale!'),
      withLabel(r, 'Así se hace ·', ''),
      withLabel(r, 'Uff, qué serie.'),
      withLabel(r, 'Anotada:'),
      withLabel(r, 'Chévere,'),
      withLabel(r, '¡Y listo!'),
    ],
    neutral: (r) => (r.n !== null ? `Serie ${r.n}${r.label ? ` · ${r.label}` : ''}` : r.label || 'Serie registrada'),
  },

  set_logged_heavier: {
    friend: (r) => [
      withLabel(r, '¡Subiste carga!'),
      withLabel(r, '¡Esa! Más pesado:'),
      withLabel(r, 'Uff, más peso y ni te despeinaste.'),
      withLabel(r, 'Cargaste más. ¡Bien!'),
      withLabel(r, 'Eso, subiendo la vara.'),
      withLabel(r, 'Más peso y con ganas.'),
      withLabel(r, '¡Qué fuerte!'),
    ],
    neutral: (r) => BANKS.set_logged.neutral(r) as string,
  },

  set_logged_more_reps: {
    friend: (r) => [
      withLabel(r, 'Más reps que la anterior.'),
      withLabel(r, '¡Más reps!'),
      withLabel(r, 'Uff, más repeticiones.'),
      withLabel(r, 'Mejorando:'),
      withLabel(r, '¡Eso! Subiendo reps.'),
      withLabel(r, 'Más reps que antes, bien ahí.'),
      withLabel(r, 'Cada vez más duro.'),
    ],
    neutral: (r) => BANKS.set_logged.neutral(r) as string,
  },

  set_pr: {
    friend: (r) => [
      withLabel(r, '¡El diablo, chico, qué buena serie! ¡Récord!', ''),
      withLabel(r, `¡Récord en ${r.exl}, parcero!`),
      withLabel(r, '¡Uff, nuevo récord!'),
      withLabel(r, '¡Se cayó el récord!'),
      withLabel(r, `¡Dale pues! Récord de ${r.exl}:`, ''),
      withLabel(r, '¡Eso es de campeón! Récord ·', ''),
      withLabel(r, '¡Mi llave, récord! Qué orgullo.', ''),
    ],
    neutral: (r) => `Récord · ${r.ex} · ${r.label}`,
  },

  last_set_of_exercise: {
    friend: (r) => [
      withLabel(r, `¡Última de ${r.exl}!`),
      withLabel(r, `Con esa cierras ${r.exl}.`),
      withLabel(r, `Cerramos ${r.exl}. ¡Qué buena serie!`),
      withLabel(r, 'Esa fue la última. ¡Chévere!'),
      withLabel(r, 'Ejercicio terminado.'),
      withLabel(r, 'Y con esa cerramos. ¡Bacano!'),
    ],
    neutral: (r) => BANKS.set_logged.neutral(r) as string,
  },

  rest_start: {
    friend: () => [
      'Respira, hidrátate y vuelve con todo.',
      'Descansa, parce. Yo te aviso cuando toque.',
      'A recuperar. Un traguito de agua y listo.',
      'Tranqui, descansa que yo cuento el tiempo.',
      'Descanso merecido. Suelta los brazos.',
      'Dale un respiro a esos músculos, jeje.',
      'Agüita y a esperar, mi llave.',
    ],
    neutral: (r) => (r.restLabel ? `Descanso de ${r.restLabel} iniciado` : ''),
  },

  rest_ending: {
    friend: () => ['Respira hondo, ya va.', 'Cinco segundos, prepárate.', 'Últimos segundos, respira.', '¡Agarra el peso!', 'Ve acomodándote, parce.', 'Ya viene la siguiente, ve poniéndote en posición.'],
    neutral: () => '',
  },

  rest_done: {
    friend: (r) => {
      const s = setOf(r)
      const S = s[0].toUpperCase() + s.slice(1)
      return [
        { t: `¡Se acabó el descanso! ${S}, dale.`, title: '¡Se acabó el descanso!', body: `${S}, dale.` },
        { t: `¡A la carga! ${S}.`, title: '¡A la carga!', body: `${S}.` },
        { t: `Listo, parce. ${S}, vamos.`, title: 'Listo, parce', body: `${S}, vamos.` },
        { t: `¡Hora de volver! ${S}.`, title: '¡Hora de volver!', body: `${S}.` },
        { t: `Descanso listo. ${S}, vamos.`, title: 'Descanso listo', body: `${S}, vamos.` },
        { t: `¡Dale, a trabajar! ${S}.`, title: '¡Dale, a trabajar!', body: `${S}.` },
      ]
    },
    neutral: (r) => ({
      t: `Descanso terminado.${r.n !== null && r.total !== null ? ` ${setOf(r)[0].toUpperCase()}${setOf(r).slice(1)}.` : ''}`,
      title: 'Descanso terminado',
      body: r.n !== null && r.total !== null ? `${setOf(r)[0].toUpperCase()}${setOf(r).slice(1)}.` : 'Descanso terminado.',
    }),
  },

  rest_skipped: {
    friend: () => ['Descanso saltado, ¡a darle!', 'Sin descanso, dale. Tú mandas.', 'Listo, nos saltamos el descanso.', 'Dale, sin pausa. ¡Tú mandas!', 'Descanso fuera. ¡A la siguiente!'],
    neutral: () => 'Descanso omitido',
  },

  next_exercise: {
    friend: (r) => {
      const where = r.total !== null ? `, serie 1 de ${r.total}` : ''
      return [
        { t: `¡Cambio de ejercicio! Sigue ${r.nextl}${where}.`, title: '¡Cambio de ejercicio!', body: `Sigue ${r.nextl}${where}.` },
        { t: `Ahora ${r.next}${where}. ¡Dale!`, title: 'Ahora toca', body: `${r.next}${where}. ¡Dale!` },
        { t: `Descanso listo. Vamos con ${r.nextl}${where}.`, title: 'Descanso listo', body: `Vamos con ${r.nextl}${where}.` },
        { t: `¡Siguiente, parce! ${r.next}${where}.`, title: '¡Siguiente, parce!', body: `${r.next}${where}.` },
        { t: `¡A cambiar de aires! ${r.next}${where}.`, title: '¡A cambiar de aires!', body: `${r.next}${where}.` },
        { t: `Uff, ahora toca ${r.nextl}${where}.`, title: 'Ya toca', body: `${r.next}${where}.` },
      ]
    },
    neutral: (r) => {
      const where = r.total !== null ? `, serie 1 de ${r.total}` : ''
      return { t: `Descanso terminado. Siguiente: ${r.next}${where}.`, title: 'Descanso terminado', body: `Siguiente: ${r.next}${where}.` }
    },
  },

  last_exercise: {
    friend: (r) => {
      const where = r.total !== null ? `, serie 1 de ${r.total}` : ''
      return [
        { t: `¡El último, parce! ${r.next}${where}. A cerrar con todo.`, title: '¡El último, parce!', body: `${r.next}${where}. A cerrar con todo.` },
        { t: `Última parada: ${r.next}${where}. ¡Uff!`, title: 'Última parada', body: `${r.next}${where}.` },
        { t: `Estamos por terminar. ${r.next}${where}, ¡dale!`, title: 'Estamos por terminar', body: `${r.next}${where}, ¡dale!` },
        { t: `¡Último ejercicio! ${r.next}${where}. Para cerrar con todo, jeje.`, title: '¡Último ejercicio!', body: `${r.next}${where}.` },
        { t: `Para cerrar bonito: ${r.next}${where}.`, title: 'Para cerrar bonito', body: `${r.next}${where}.` },
        { t: `¡Casi lo logramos! ${r.next}${where}.`, title: '¡Casi lo logramos!', body: `${r.next}${where}.` },
      ]
    },
    neutral: (r) => BANKS.next_exercise.neutral(r),
  },

  workout_done: {
    friend: (r) => {
      const sum = summaryBits(r)
      const tail = sum ? ` ${sum}.` : ''
      // a record is always worth saying out loud, whichever variant comes up
      const pr = r.prs > 0 ? ` ${plural(r.prs, 'récord', 'récords')}.` : ''
      const done = r.sets !== null && r.sets > 0
      const out: Variant[] = [
        { t: `¡Qué sesión, ${r.nick}!${tail}`, s: `¡Qué sesión, ${r.nick}!${r.sets !== null ? ` ${plural(r.sets, 'serie', 'series')}.` : ''}${pr}` },
        { t: `Entreno completo, mi llave.${tail} A descansar.`, s: `Entreno completo, mi llave.${pr} A descansar.` },
        { t: `¡Uff, quedó listo!${tail}`, s: `¡Uff, quedó listo!${pr}` },
        { t: `Eso fue un entrenazo.${tail}`, s: `Eso fue un entrenazo.${pr}` },
        { t: `¡Bien, ${r.nick}! Hoy sumaste.${tail}`, s: `¡Bien, ${r.nick}! Hoy sumaste.${pr}` },
      ]
      if (done) out.push({ t: `Misión cumplida, parce.${tail}`, s: `Misión cumplida, parce.${pr}` })
      return out
    },
    neutral: (r) => `${r.sets !== null ? plural(r.sets, 'serie', 'series') : 'Entreno'}${r.duration ? ` en ${r.duration}` : ''}. Buen trabajo.`,
  },

  undo: {
    friend: () => ['Tranqui, parce, la borro.', 'Listo, borrada. Ahí vamos de nuevo.', 'Sin lío, la deshice.', 'Hecho, como si nada.', 'Quitada. Dale otra vez.', 'Ya la saqué, tranquilo.'],
    neutral: () => 'Serie deshecha',
  },

  skipped: {
    friend: (r) => [
      r.ex !== 'el ejercicio' ? `Saltamos ${r.exl}. Sin drama.` : 'Ejercicio saltado. Sin drama.',
      'Listo, nos lo saltamos. ¡Seguimos!',
      'Pasamos de este, parce. ¡Vamos con el siguiente!',
      'Saltado. A veces toca así, tranqui.',
      'Chao a ese. ¡Dale al que sigue!',
      'Hecho, lo dejamos para otro día.',
    ],
    neutral: (r) => (r.ex !== 'el ejercicio' ? `Saltado: ${r.ex}` : 'Ejercicio saltado'),
  },

  swap_done: {
    friend: (r) => [
      `Cambiamos a ${r.exl}. ¡Bacano!`,
      `Listo, ahora ${r.exl}. ¡Dale!`,
      `Hecho: ${r.exl}.`,
      `Cambio hecho. Vamos con ${r.exl}.`,
      `De una, ${r.exl} entra en juego.`,
      `Chévere, ahora toca ${r.exl}.`,
    ],
    neutral: (r) => (r.from ? `Cambiado: ${r.from} → ${r.ex}` : `Cambiado a ${r.ex}`),
  },

  exercise_added: {
    friend: (r) => [
      r.short ? `${r.ex} añadido, ¡dale!` : `${r.ex} añadido al entreno. ¡Dale!`,
      r.short ? `Listo, ${r.exl} entra al combo.` : `Listo, ${r.exl} entra al entreno.`,
      r.short ? `${r.ex} agregado, parce.` : `Agregué ${r.exl} al entreno, parce.`,
      r.short ? `¡Bacano! ${r.ex} añadido.` : `¡Bacano! ${r.ex} ya está en tu entreno.`,
      r.short ? `De una: ${r.ex}.` : `De una, ${r.exl} quedó en el entreno.`,
    ],
    neutral: (r) => (r.short ? `${r.ex} añadido` : `${r.ex} añadido al entreno`),
  },

  no_session: {
    friend: () => [
      'Todavía no hay entreno en curso, parce. Empieza uno y dime tus series (por ejemplo «80 por 10»).',
      'Aún no estás entrenando, mi llave. Arranca uno y me dices las series («80 por 10»).',
      'No hay entreno activo. Empieza uno y dime «80 por 10» para anotar.',
      'Primero toca empezar el entreno, parce. Luego me dices «80 por 10».',
      'Sin entreno en curso por ahora. Empieza uno y yo anoto tus series.',
    ],
    neutral: () => 'No hay un entreno en curso. Empieza uno y dime tus series (por ejemplo «80 por 10»).',
  },

  unknown_voice: {
    friend: () => [
      'No te entendí bien, repítemelo. Prueba «80 por 10».',
      'Uy, se me fue eso. ¿Me lo repites?',
      'No te cogí esa, parce. Dime «80 por 10» o «siguiente».',
      'No te escuché bien, ¿otra vez?',
      'Se me enredó el oído. Repítelo, porfa.',
      'Eso no lo entendí, mi llave. Prueba «80 por 10».',
    ],
    neutral: () => 'No te entendí. Prueba «80 por 10» o «siguiente».',
  },

  offline: {
    friend: (r) => [
      `Uy, no logré conectar con la IA. Igual te ayudo sin ella: ${r.help}`,
      `Parece que no hay conexión, parce. Sin IA igual puedo esto: ${r.help}`,
      `No pude hablar con la IA ahora. Pero esto sí lo hago: ${r.help}`,
      `Se cayó la conexión con la IA. Mientras tanto te ayudo con esto: ${r.help}`,
      `La IA no responde, mi llave. Yo me encargo de lo básico: ${r.help}`,
    ],
    neutral: (r) => `No pude conectar con la IA; esto sí puedo hacer: ${r.help}`,
  },

  ai_down: {
    friend: (r) => [
      `La IA no está activada en esta versión, parce. Esto sí puedo hacer: ${r.help}`,
      `Aquí no tengo la IA encendida. Igual te ayudo con esto: ${r.help}`,
      `Sin IA por acá, mi llave, pero esto sí lo hago: ${r.help}`,
      `La IA no está disponible en esta versión. Te ayudo con lo básico: ${r.help}`,
    ],
    neutral: (r) => `La IA no está activada en esta versión de la app. Esto sí puedo hacer: ${r.help}`,
  },

  ai_off: {
    friend: (r) => [
      `Tienes la IA apagada en Ajustes, parce. Igual puedo esto: ${r.help}`,
      `La IA está apagada en Ajustes. Mientras tanto te ayudo con esto: ${r.help}`,
      `Apagaste la IA en Ajustes, mi llave. Esto sí puedo hacer: ${r.help}`,
      `Sin IA (la apagaste en Ajustes), pero esto sí lo hago: ${r.help}`,
    ],
    neutral: (r) => `Tienes la IA apagada en Ajustes. Esto sí puedo hacer: ${r.help}`,
  },

  ai_limit: {
    friend: (r) =>
      r.cap !== null
        ? [
            `Uff, hoy ya gastaste tus ${r.cap} consultas con IA. Mañana vuelven. Mientras tanto: ${r.help}`,
            `Se acabaron las ${r.cap} consultas de hoy, parce. Mañana hay más. Por ahora: ${r.help}`,
            `Llegaste al tope de ${r.cap} consultas con IA hoy. Sin ella te ayudo con esto: ${r.help}`,
            `Ya usaste tus ${r.cap} consultas de hoy, mi llave. Mañana se renuevan. Mientras tanto: ${r.help}`,
          ]
        : [
            `La IA llegó a su límite por ahora, parce. Sin ella puedo esto: ${r.help}`,
            `La IA está al tope por el momento. Mientras tanto te ayudo con esto: ${r.help}`,
            `Uy, la IA no da más por ahora. Esto sí puedo hacer: ${r.help}`,
            `La IA descansa un rato, mi llave. Mientras, esto sí lo hago: ${r.help}`,
          ],
    neutral: (r) =>
      r.cap !== null
        ? `Hoy ya usaste tus ${r.cap} consultas con IA. Mañana vuelven. Mientras tanto: ${r.help}`
        : `La IA llegó a su límite por ahora. Esto sí puedo hacer sin ella: ${r.help}`,
  },

  plan_built: {
    friend: (r) => {
      const meta = `${r.count !== null ? `${r.count} ejercicios` : ''}${r.minutes !== null ? `${r.count !== null ? ' ' : ''}(~${r.minutes} min)` : ''}`.trim()
      const name = r.routine ? `«${r.routine}»` : 'tu entreno'
      const go = r.next ? ` Arrancas con ${r.next}.` : ''
      return [
        `Listo, te armé ${name}${meta ? `: ${meta}` : ''}.${go}`,
        `¡Quedó! ${name}${meta ? ` · ${meta}` : ''}.${go}`,
        `Ya tienes ${name}${meta ? `, ${meta}` : ''}.${go} ¡Dale!`,
        `Te lo armé, parce: ${name}${meta ? `, ${meta}` : ''}.${go}`,
        `Entreno servido: ${name}${meta ? `, ${meta}` : ''}.${go}`,
      ]
    },
    neutral: (r) => r.detail || 'Listo.',
  },

  saved: {
    friend: (r) => [`Anotado, parce: ${r.detail}.`, `Guardado, mi llave: ${r.detail}.`, `Listo, quedó: ${r.detail}.`, `De una, ya lo guardé: ${r.detail}.`, `Hecho. Guardé: ${r.detail}.`],
    neutral: (r) => `Guardado: ${r.detail}.`,
  },

  ok: {
    friend: (r) => [`Hecho, parce: ${r.detail}.`, `Listo, mi llave: ${r.detail}.`, `De una: ${r.detail}.`, `Quedó: ${r.detail}.`, `Listo el pollo: ${r.detail}.`],
    neutral: (r) => `Listo: ${r.detail}.`,
  },
}

/** Moments whose neutral voice never speaks (the callers skip an empty line). */
export const SILENT_WHEN_NEUTRAL: ReadonlySet<Moment> = new Set<Moment>(['workout_start', 'exercise_start', 'rest_ending'])

