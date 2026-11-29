/**
 * LOCAL WORKOUT COMPOSER — free, offline, deterministic. Turns a Spanish request ("un entrenamiento enfocado a
 * potencia de boxeo", "rutina rápida de pierna", "full body 30 min en casa con mancuernas") into a ready-to-start
 * session: ordered exercises with sets / reps / rest, sized to the requested duration.
 *
 *   composeWorkout(request, { profile, equipment, unit }) → ComposedWorkout | null   (null = not a workout request)
 *   parseWorkoutRequest(request) → WorkoutSpec | null                              (just the parsed intent)
 *
 * How it builds a session
 * 1. Parse the intent: style (boxeo / potencia / fuerza / hipertrofia / resistencia / movilidad / cardio / quema grasa),
 *    body areas, duration ("30 min", "una hora", "rápido" ≈ 25 min), equipment ("en casa", "con mancuernas",
 *    "sin equipo", "en el gym") and level.
 * 2. Pick a template of SLOTS in session order (warm-up → explosive → compounds → accessories → finisher → core).
 *    Sport templates (boxing power: explosive lower + rotational + upper "punch" + rounds + anti-rotation core) are
 *    fixed; area sessions interleave the slots of every requested area.
 * 3. Fill each slot (in priority order) with the first preferred exercise that the equipment and level allow, then
 *    any exercise of the slot's FOCUS, then a focus-aware substitute from relatedExercises().
 * 4. Prescribe sets/reps/rest per role and goal (planner.prescribe for regular lifting), then keep the highest-priority
 *    slots that fit the time budget and trim/add sets to land close to it.
 * Same input → same output (no randomness, no clock).
 */
import type { Equipment, EquipmentProfile, Exercise, Goal, Level, Profile, Unit } from '../types'
import { EXERCISES, getBuiltinExercise, MUSCLE_LABEL } from '../../data/exercises'
import { focusOf, type ExerciseFocus } from '../../data/focus'
import { PROFILE_EQUIPMENT, LEVEL_RANK, normalizeText, relatedExercises } from '../recommend'
import { prescribe } from '../planner'
import { wordsToNumber } from '../voice/parse'

/* ================================================================ public types */

export type WorkoutStyle = 'boxing' | 'power' | 'strength' | 'muscle' | 'endurance' | 'mobility' | 'cardio' | 'fat_loss'

export type WorkoutArea =
  | 'full'
  | 'upper'
  | 'lower'
  | 'push'
  | 'pull'
  | 'legs'
  | 'glutes'
  | 'hamstrings'
  | 'calves'
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'arms'
  | 'biceps'
  | 'triceps'
  | 'core'

/** What the request asked for (null = not said). */
export interface WorkoutSpec {
  style: WorkoutStyle | null
  areas: WorkoutArea[]
  minutes: number | null
  quick: boolean
  /** Equipment the text named: an explicit set, or null to use the profile. */
  equipment: { allowed: Equipment[]; label: string } | null
  level: Level | null
  /** Equipment the text rules out ("sin mancuernas", "sin barra", "sin máquinas"). */
  exclude?: Equipment[]
  /** "sin cardio": no conditioning / cardio blocks. */
  noCardio?: boolean
  /** "menos ejercicios": a shorter list (same time, more sets). */
  fewer?: boolean
  /** Interval formats: HIIT / tabata / circuit sessions are built from timed conditioning work. */
  intervals?: 'hiit' | 'tabata' | 'circuit' | null
  /** Sport the session is for ("para fútbol", "para natación"): shapes the template and the name. */
  sport?: Sport | null
}

export type Sport = 'running' | 'football' | 'swimming' | 'tennis' | 'basketball' | 'volleyball' | 'cycling' | 'rugby' | 'climbing' | 'crossfit'

/** Role of an item in the session (drives prescription and ordering; handy for UI labels). */
export type ComposedRole = 'warmup' | 'power' | 'main' | 'accessory' | 'core' | 'rounds' | 'conditioning' | 'cardio' | 'mobility'

export interface ComposedItem {
  exerciseId: string
  sets: number
  repsMin: number
  repsMax: number
  restSec: number
  /** For 'time' exercises: seconds per set (repsMin/repsMax are 0). */
  targetSeconds?: number
  role: ComposedRole
}

export interface ComposedWorkout {
  name: string
  /** 'Pecho · Tríceps' — primary muscles trained. */
  focus: string
  /** Estimated duration (work + rest + transitions). */
  minutes: number
  items: ComposedItem[]
  /** One or two Spanish sentences explaining the structure. */
  rationale: string
  spec: WorkoutSpec
}

export interface ComposeContext {
  profile?: Partial<Pick<Profile, 'goal' | 'level' | 'equipment'>> | null
  /** Where the user trains (profile/plan); the request text can override it ("en casa", "sin equipo"). */
  equipment?: EquipmentProfile | null
  unit?: Unit
  /** Compose a general session even when the text is not recognisably a workout request. */
  force?: boolean
}

/* ================================================================ parsing */

const AREA_WORDS: [RegExp, WorkoutArea][] = [
  [/\b(full ?body|fullbody|cuerpo completo|todo el cuerpo|cuerpo entero|completo|completa|general)\b/, 'full'],
  [/\b(tren superior|torso|parte (de )?arriba|upper)\b/, 'upper'],
  [/\b(tren inferior|parte (de )?abajo|lower)\b/, 'lower'],
  [/\b(empuje|empujes|push)\b/, 'push'],
  [/\b(tiron|tirones|traccion|pull)\b/, 'pull'],
  [/\b(piernas?|cuadriceps|cuads?|leg day|legs?)\b/, 'legs'],
  [/\b(gluteos?|cola|pompas|nalgas|booty)\b/, 'glutes'],
  [/\b(femorales?|isquios?|isquiotibiales)\b/, 'hamstrings'],
  [/\b(pantorrillas?|gemelos?)\b/, 'calves'],
  [/\b(pecho|pectorales?|pectoral)\b/, 'chest'],
  [/\b(espalda|dorsales?)\b/, 'back'],
  [/\b(hombros?|deltoides)\b/, 'shoulders'],
  [/\bbrazos?\b/, 'arms'],
  [/\bbiceps\b/, 'biceps'],
  [/\btriceps\b/, 'triceps'],
  [/\b(core|abdomen|abdominales|abdominal|abs|zona media|oblicuos)\b/, 'core'],
]

const STYLE_WORDS: [RegExp, WorkoutStyle][] = [
  [/\b(boxeo|boxear|boxeador|boxeadora|box|kickboxing|kick boxing|muay thai|mma|artes marciales|pelea|peleador|combate|golpes?|pegada|punetazos?)\b/, 'boxing'],
  [/\b(potencia|explosiv[oa]s?|explosividad|pliometri\w*|atletic[oa]s?|velocidad|power)\b/, 'power'],
  [/\b(movilidad|estiramientos?|estirar|flexibilidad|mobility|recuperacion activa)\b/, 'mobility'],
  [/\b(cardio|aerobico|aerobicos|correr|carrera)\b/, 'cardio'],
  [/\b(quema ?grasa|quemar (grasa|calorias)|perder (grasa|peso)|bajar (de )?peso|adelgazar|definir|definicion|hiit|metabolico|tabata|circuito)\b/, 'fat_loss'],
  [/\b(resistencia|aguante|endurance)\b/, 'endurance'],
  [/\b(fuerza|fuerte|pesado|strength)\b/, 'strength'],
  [/\b(hipertrofia|masa|musculo|muscular|volumen|crecer|tonificar|bombeo)\b/, 'muscle'],
]

const NOUN = /\b(entreno|entrenos|entrenamiento|entrenamientos|rutina|rutinas|rutinita|sesion|workout|circuito|wod|clase)\b/
const NOUN_START = /^(?:(?:un|una)\s+)?(?:entreno|entrenamiento|rutina|rutinita|sesion|workout|circuito|wod)\b/
/** A statement about a routine ("la rutina de pierna está pesada"), not a request. */
const STATEMENT = /\b(esta|estuvo|es|fue|era|me (queda|quedo|parece|parecio|cuesta|costo|gusta|gusto))\b/
const CREATE_VERB =
  /\b(hazme|haz|hagamos|hacer|armame|arma|armar|armemos|creame|crea|crear|genera|generame|generar|disena|disename|preparame|prepara|propon|proponme|sugiereme|sugiere|recomiendame|dame|quiero|quisiera|necesito|ponme|pon|planeame|montame|monta|entrenar|entrenemos|entreno de|toca)\b/
const START_VERB = /\b(empieza|empezar|empecemos|inicia|iniciar|iniciemos|comienza|comenzar|comencemos|arranca|arrancar|arranquemos|vamos con|vamos a)\b/
const POLITE_Q = /^(me (haces|armas|das|preparas|creas|puedes|podrias|ayudas)|puedes|podrias|me ayudas)\b/
const QUESTION_START = /^(que|cual|cuales|cuanto|cuanta|cuantos|cuantas|como|por que|porque|donde|cuando|quien|debo|deberia|conviene|sirve|es bueno|es malo)\b/
const NEGATED = /\b(no (quiero|me|puedo|voy|hagas|pongas)|nunca)\b/

const QUICK = /\b(rapid[oa]s?|rapidit[oa]|express|expres|cort[oa]|cortit[oa]|breve|poco tiempo|sin tiempo|de pasada)\b/
const LONG = /\b(larg[oa]|extens[oa])\b/

/** "sin X": equipment ruled out (or "sin cardio"). Matched and REMOVED before anything else is detected. */
const NEGATED_EQUIPMENT: [RegExp, Equipment[] | 'cardio'][] = [
  [/\bsin (las |los )?mancuernas?\b/g, ['dumbbell']],
  [/\bsin (la |las )?(barras?|barra libre|barra olimpica)\b(?! (de dominadas|fija))/g, ['barbell', 'ez_bar', 'smith']],
  [/\bsin (las )?(maquinas?|multipower|smith)\b/g, ['machine', 'smith']],
  [/\bsin (las )?(poleas?|cables?)\b/g, ['cable']],
  [/\bsin (las )?(kettlebells?|pesas? rusas?)\b/g, ['kettlebell']],
  [/\bsin (nada de )?(cardio|aerobicos?|correr)\b/g, 'cardio'],
]
const MACHINES_ONLY = /\b(solo|solamente|nada mas|unicamente) (con )?(las )?maquinas?\b|\b(en|con) (las )?maquinas?\b/
const MACHINE_SET: Equipment[] = ['machine', 'cable', 'smith', 'bodyweight', 'bench']
const FEWER = /\b(menos ejercicios|menos cosas|pocos ejercicios|solo (unos )?(pocos|\d|tres|cuatro) ejercicios)\b/
const INTERVALS: [RegExp, 'hiit' | 'tabata' | 'circuit'][] = [
  [/\btabata\b/, 'tabata'],
  [/\b(hiit|intervalos|interval)\b/, 'hiit'],
  [/\b(circuito|circuitos|metabolico|metcon)\b/, 'circuit'],
]
/** Sports the request is "for" (boxing/combat is a style of its own). */
export const SPORT_RE =
  /\b(futbol\w*|soccer|natacion|nadador\w*|nadar|running|corredor\w*|correr mejor|para correr|maraton\w*|ciclismo|ciclista\w*|tenis\w*|padel|basket\w*|baloncesto|basquet\w*|voley\w*|voleibol|rugby|escalada|escalador\w*|crossfit)\b/
const SPORT_WORDS: [RegExp, Sport][] = [
  [/\b(futbol\w*|soccer)\b/, 'football'],
  [/\b(natacion|nadador\w*|nadar)\b/, 'swimming'],
  [/\b(running|corredor\w*|correr mejor|para correr|maraton\w*)\b/, 'running'],
  [/\b(ciclismo|ciclista\w*)\b/, 'cycling'],
  [/\b(tenis\w*|padel)\b/, 'tennis'],
  [/\b(basket\w*|baloncesto|basquet\w*)\b/, 'basketball'],
  [/\b(voley\w*|voleibol)\b/, 'volleyball'],
  [/\brugby\b/, 'rugby'],
  [/\b(escalada|escalador\w*)\b/, 'climbing'],
  [/\bcrossfit\b/, 'crossfit'],
]

const MIN_UNITS = new Set(['min', 'mins', 'minuto', 'minutos', 'm', 'minutitos'])

function minutesIn(n: string): number | null {
  if (/\bhora y media\b/.test(n)) return 90
  if (/\bmedia hora\b/.test(n)) return 30
  if (/\b(una|1) hora y cuarto\b/.test(n)) return 75
  const hours = /\b(\d|una|dos) horas?\b/.exec(n)
  if (hours) return hours[1] === 'una' ? 60 : hours[1] === 'dos' ? 120 : Number(hours[1]) * 60
  const tokens = n.split(' ')
  for (let i = 0; i < tokens.length; i++) {
    if (!MIN_UNITS.has(tokens[i])) continue
    if (/^\d{1,3}$/.test(tokens[i - 1] ?? '')) return Number(tokens[i - 1])
    for (let len = Math.min(4, i); len >= 1; len--) {
      const v = wordsToNumber(tokens.slice(i - len, i).join(' '))
      if (v !== null && v > 0) return v
    }
  }
  return null
}

const ALL_EQUIPMENT: Equipment[] = [
  'barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'band', 'smith', 'ez_bar', 'pullup_bar', 'bench',
  'medicine_ball', 'landmine', 'box', 'jump_rope', 'heavy_bag',
]

const EXTRA_EQUIPMENT: [RegExp, Equipment[]][] = [
  [/\b(kettlebells?|pesas? rusas?)\b/, ['kettlebell']],
  [/\b(bandas?|ligas?|elasticos?)\b/, ['band']],
  [/\b(barra de dominadas|barra fija)\b/, ['pullup_bar']],
  [/\b(cuerda|lazo|comba|soga)\b/, ['jump_rope']],
  [/\b(saco|costal|bolsa de boxeo)\b/, ['heavy_bag']],
  [/\b(balon medicinal|balones medicinales|med ball|slam ball)\b/, ['medicine_ball']],
  [/\b(cajon|cajones|caja pliometrica|step)\b/, ['box']],
  [/\bbanco\b/, ['bench']],
]

function equipmentIn(n: string, profileEq: EquipmentProfile): WorkoutSpec['equipment'] {
  const extras = new Set<Equipment>()
  for (const [re, eqs] of EXTRA_EQUIPMENT) if (re.test(n)) for (const e of eqs) extras.add(e)
  const withExtras = (base: Equipment[]) => [...new Set([...base, ...extras])]
  if (/\b(sin equipo|sin equipamiento|sin pesas|sin nada|sin material|sin implementos|peso corporal|calistenia|solo (con )?mi cuerpo)\b/.test(n)) {
    return { allowed: withExtras(['bodyweight']), label: 'sin equipo' }
  }
  if (MACHINES_ONLY.test(n)) return { allowed: withExtras(MACHINE_SET), label: 'en máquinas' }
  const gym = /\b(gym|gimnasio|gimnacio|gimnas)\b/.test(n)
  if (gym) return { allowed: ALL_EQUIPMENT.slice(), label: 'en el gym' }
  if (/\bmancuernas?\b/.test(n)) return { allowed: withExtras(['dumbbell', 'bench', 'bodyweight']), label: 'con mancuernas' }
  if (/\b(en casa|desde casa|en mi casa|casa|hotel|parque|al aire libre)\b/.test(n)) {
    const base = profileEq === 'gym' ? ['bodyweight' as Equipment] : [...(PROFILE_EQUIPMENT[profileEq] ?? ['bodyweight'])]
    return { allowed: withExtras(base), label: 'en casa' }
  }
  if (extras.size) {
    const base = PROFILE_EQUIPMENT[profileEq] ?? ALL_EQUIPMENT
    return { allowed: withExtras([...base]), label: 'con tu equipo' }
  }
  return null
}

function levelIn(n: string): Level | null {
  if (/\b(principiante|principiantes|novato|novata|empezando|basico|basica|primera vez|nunca he entrenado|facil|suave|tranqui|tranquilo)\b/.test(n)) return 'beginner'
  if (/\bintermedi[oa]\b/.test(n)) return 'intermediate'
  if (/\b(avanzad[oa]|pro|dificil|intens[oa]|dur[oa]|hardcore|exigente|brutal)\b/.test(n)) return 'advanced'
  return null
}

/**
 * Parse a workout request. Returns null when the text is not asking for a workout ("80 por 10", "¿qué rutina me toca?",
 * "mi rutina de pierna está pesada"). `profileEq` only affects what "en casa" means.
 */
export function parseWorkoutRequest(text: string, profileEq: EquipmentProfile = 'gym', force = false): WorkoutSpec | null {
  const raw = (text ?? '').trim()
  if (!raw || raw.length > 400) return null
  const n = normalizeText(raw)
  if (!n) return null
  const spec = specOf(n, profileEq)
  if (force) return spec
  if (NEGATED.test(n)) return null
  const question = raw.includes('?') || raw.includes('¿') || QUESTION_START.test(n)
  if (question && !POLITE_Q.test(n)) return null
  const content = spec.style !== null || spec.areas.length > 0 || !!spec.sport
  const verb = CREATE_VERB.test(n) || START_VERB.test(n) || POLITE_Q.test(n)
  const noun = NOUN.test(n)
  const tokens = n.split(' ').length
  // "hazme un entreno", "ármame una rutina de pierna", "entreno de potencia de boxeo", "rutina rápida de pierna"
  if (noun && (verb || (NOUN_START.test(n) && !STATEMENT.test(n)))) {
    // "dame mi rutina" / "empieza la rutina" with nothing else = the user's saved routine, not a new one
    if (!content && spec.minutes === null && !spec.quick && /\b(la|mi|tu|el|esa|esta) (rutina|entreno|entrenamiento|sesion)\b/.test(n)) return null
    // "iniciar entreno libre" / "empieza el entreno" start a workout; only creation verbs ask for a new one
    if (!content && spec.minutes === null && !spec.quick && (!CREATE_VERB.test(n) || /\blibre\b/.test(n))) return null
    return spec
  }
  // "hazme pierna", "quiero entrenar pecho y espalda", "dame algo de cardio"
  if (verb && content && tokens <= 14) return spec
  // "cardio sin equipo 20 min", "pecho y tríceps una hora", "full body 30 min en casa"
  if (content && (spec.minutes !== null || spec.equipment !== null || spec.quick || !!spec.exclude?.length || spec.noCardio) && tokens <= 10) return spec
  // "potencia de piernas", "boxeo", "fuerza tren superior" (a training style, optionally with an area)
  if (spec.style !== null && !question && tokens <= 5) return spec
  return null
}

function specOf(n0: string, profileEq: EquipmentProfile): WorkoutSpec {
  // "sin mancuernas" / "sin cardio" are constraints, never requests: strip them before detecting anything
  const exclude = new Set<Equipment>()
  let noCardio = false
  let n = n0
  for (const [re, what] of NEGATED_EQUIPMENT) {
    n = n.replace(re, () => {
      if (what === 'cardio') noCardio = true
      else for (const e of what) exclude.add(e)
      return ' '
    })
  }
  n = n.replace(/\s+/g, ' ').trim()
  let sport: Sport | null = null
  for (const [re, sp] of SPORT_WORDS) {
    if (re.test(n)) {
      sport = sp
      break
    }
  }
  // the sport word itself ("correr mejor") is not a style request
  const styleText = sport ? n.replace(new RegExp(SPORT_RE.source, 'g'), ' ') : n
  let intervals: WorkoutSpec['intervals'] = null
  for (const [re, kind] of INTERVALS) {
    if (re.test(n)) {
      intervals = kind
      break
    }
  }
  const areas: WorkoutArea[] = []
  for (const [re, a] of AREA_WORDS) if (re.test(n) && !areas.includes(a)) areas.push(a)
  let style: WorkoutStyle | null = null
  for (const [re, s] of STYLE_WORDS) {
    if (re.test(styleText)) {
      style = s
      break
    }
  }
  if (intervals && style === null) style = 'fat_loss'
  // sports train power (field / court) or strength (pull-dominant or endurance sports) unless the text says otherwise
  if (sport && (style === null || style === 'cardio' || style === 'endurance')) {
    style = sport === 'swimming' || sport === 'climbing' || sport === 'cycling' ? 'strength' : sport === 'crossfit' ? 'fat_loss' : 'power'
    if (sport === 'crossfit') intervals = intervals ?? 'circuit'
  }
  const minutes = minutesIn(n) ?? (LONG.test(n) ? 70 : null)
  const equipment = equipmentIn(n, profileEq)
  return {
    style,
    // "entreno completo de pierna": a named area wins over the generic "completo"
    areas: areas.length > 1 ? areas.filter((a) => a !== 'full') : areas,
    minutes: minutes === null ? null : Math.max(10, Math.min(120, Math.round(minutes))),
    quick: QUICK.test(n),
    equipment,
    level: levelIn(n),
    exclude: [...exclude],
    noCardio,
    fewer: FEWER.test(n),
    intervals,
    sport,
  }
}

/* ================================================================ templates */

type Region = 'lower' | 'upper' | 'core' | 'cond'

interface Slot {
  foci: ExerciseFocus[]
  prefer: string[]
  role: ComposedRole
  region: Region
  /** Lower = more important (kept first when time is short). */
  prio: number
  /** Always kept, even when time is short (shortened to 2 sets instead of dropped): warm-ups, the sport's core block. */
  keep?: boolean
}

const S = (role: ComposedRole, region: Region, prio: number, foci: ExerciseFocus[], prefer: string[], keep?: boolean): Slot => ({ role, region, prio, foci, prefer, ...(keep ? { keep } : {}) })

// --- reusable slot catalogue (prefer lists are ordered gym-first; equipment filtering picks the doable one)
const SQUAT = ['back-squat', 'goblet-squat', 'hack-squat', 'leg-press', 'smith-squat', 'bodyweight-squat']
const HINGE = ['romanian-deadlift', 'dumbbell-romanian-deadlift', 'single-leg-rdl', 'kettlebell-swing', 'glute-bridge']
const SPLIT = ['bulgarian-split-squat', 'dumbbell-lunge', 'step-up', 'bodyweight-bulgarian-split-squat', 'bodyweight-lunge']
const FLAT = ['bench-press', 'dumbbell-bench-press', 'machine-chest-press', 'dumbbell-floor-press', 'push-up', 'knee-push-up']
const INCLINE = ['incline-dumbbell-press', 'incline-bench-press', 'incline-machine-press', 'decline-push-up', 'push-up']
const FLY = ['cable-crossover', 'pec-deck', 'dumbbell-fly']
const VPULL = ['pull-up', 'lat-pulldown', 'band-assisted-pull-up', 'assisted-pull-up-machine', 'chin-up']
const ROW = ['barbell-row', 'seated-cable-row', 'dumbbell-row', 'machine-row', 'inverted-row', 'band-row']
const OHP = ['overhead-press', 'dumbbell-shoulder-press', 'machine-shoulder-press', 'arnold-press', 'pike-push-up']
const LATERAL = ['lateral-raise', 'cable-lateral-raise', 'band-lateral-raise']
const REAR = ['face-pull', 'rear-delt-fly', 'reverse-pec-deck', 'band-pull-apart', 'prone-ytw']
const CURL = ['barbell-curl', 'dumbbell-curl', 'ez-bar-curl', 'cable-curl', 'band-curl']
const HAMMER = ['hammer-curl', 'dumbbell-curl', 'band-curl']
const TRI_PRESS = ['close-grip-bench-press', 'dips', 'diamond-push-up', 'bench-dips']
const TRI_EXT = ['triceps-pushdown', 'triceps-kickback', 'band-triceps-extension', 'bench-dips']
const TRI_OH = ['cable-overhead-triceps-extension', 'overhead-triceps-extension', 'skull-crusher', 'diamond-push-up']
const HIP_THRUST = ['hip-thrust', 'dumbbell-hip-thrust', 'glute-bridge', 'single-leg-glute-bridge']
const LEG_CURL = ['lying-leg-curl', 'seated-leg-curl', 'sliding-leg-curl', 'nordic-curl']
const CALF = ['standing-calf-raise', 'dumbbell-calf-raise', 'bodyweight-calf-raise']
const ANTI_EXT = ['plank', 'ab-wheel-rollout', 'dead-bug']
const ANTI_ROT = ['pallof-press', 'band-pallof-press', 'side-plank', 'bird-dog']
const CONDITIONING = ['jump-rope', 'mountain-climber', 'burpee', 'high-knees', 'jumping-jack']

const AREA_SLOTS: Record<Exclude<WorkoutArea, 'full'>, Slot[]> = {
  legs: [
    S('main', 'lower', 0, ['squat'], SQUAT),
    S('main', 'lower', 1, ['hip_hinge'], HINGE),
    S('accessory', 'lower', 2, ['split_squat'], SPLIT),
    S('accessory', 'lower', 3, ['knee_extension', 'squat'], ['leg-extension', 'leg-press', 'goblet-squat', 'jump-squat', 'wall-sit']),
    S('accessory', 'lower', 4, ['knee_flexion'], LEG_CURL),
    S('accessory', 'lower', 5, ['calf_straight'], CALF),
  ],
  lower: [
    S('main', 'lower', 0, ['squat'], SQUAT),
    S('main', 'lower', 1, ['hip_hinge'], HINGE),
    S('accessory', 'lower', 2, ['split_squat'], SPLIT),
    S('accessory', 'lower', 3, ['hip_thrust'], HIP_THRUST),
    S('accessory', 'lower', 4, ['knee_flexion'], LEG_CURL),
    S('accessory', 'lower', 5, ['calf_straight'], CALF),
  ],
  glutes: [
    S('main', 'lower', 0, ['hip_thrust'], HIP_THRUST),
    S('main', 'lower', 1, ['hip_hinge'], HINGE),
    S('accessory', 'lower', 2, ['split_squat'], ['bulgarian-split-squat', 'step-up', 'dumbbell-lunge', 'bodyweight-bulgarian-split-squat', 'bodyweight-lunge']),
    S('accessory', 'lower', 3, ['hip_abduction'], ['hip-abduction-machine', 'band-lateral-walk']),
    S('accessory', 'lower', 4, ['glute_kickback', 'hip_thrust'], ['cable-glute-kickback', 'single-leg-glute-bridge']),
  ],
  hamstrings: [
    S('main', 'lower', 0, ['hip_hinge'], HINGE),
    S('accessory', 'lower', 1, ['knee_flexion'], LEG_CURL),
    S('accessory', 'lower', 2, ['hip_thrust'], HIP_THRUST),
    S('accessory', 'lower', 3, ['knee_flexion'], ['seated-leg-curl', 'sliding-leg-curl', 'nordic-curl']),
  ],
  calves: [S('accessory', 'lower', 0, ['calf_straight'], CALF), S('accessory', 'lower', 1, ['calf_seated', 'calf_straight'], ['seated-calf-raise', 'bodyweight-calf-raise'])],
  chest: [
    S('main', 'upper', 0, ['chest_press_flat'], FLAT),
    S('accessory', 'upper', 1, ['chest_press_incline'], INCLINE),
    S('accessory', 'upper', 2, ['chest_fly', 'chest_press_decline'], [...FLY, 'incline-push-up']),
    S('accessory', 'upper', 3, ['chest_press_decline', 'triceps_press'], ['decline-bench-press', 'dips', 'incline-push-up']),
  ],
  back: [
    S('main', 'upper', 0, ['vertical_pull'], VPULL),
    S('main', 'upper', 1, ['horizontal_row'], ROW),
    S('accessory', 'upper', 2, ['horizontal_row'], ['dumbbell-row', 'seated-cable-row', 'inverted-row', 'band-row']),
    S('accessory', 'upper', 3, ['lat_straight_arm'], ['straight-arm-pulldown', 'dumbbell-pullover']),
    S('accessory', 'upper', 4, ['rear_delt'], REAR),
  ],
  shoulders: [
    S('main', 'upper', 0, ['overhead_press'], OHP),
    S('accessory', 'upper', 1, ['lateral_raise'], LATERAL),
    S('accessory', 'upper', 2, ['rear_delt'], REAR),
    S('accessory', 'upper', 3, ['front_raise', 'overhead_press'], ['front-raise', 'arnold-press', 'pike-push-up']),
  ],
  biceps: [S('accessory', 'upper', 0, ['biceps_curl'], CURL), S('accessory', 'upper', 1, ['hammer_curl'], HAMMER), S('accessory', 'upper', 2, ['biceps_curl'], ['incline-dumbbell-curl', 'preacher-curl', 'cable-curl', 'band-curl'])],
  triceps: [S('accessory', 'upper', 0, ['triceps_press'], TRI_PRESS), S('accessory', 'upper', 1, ['triceps_extension'], TRI_EXT), S('accessory', 'upper', 2, ['triceps_overhead'], TRI_OH)],
  arms: [
    S('accessory', 'upper', 0, ['biceps_curl'], CURL),
    S('accessory', 'upper', 0, ['triceps_press'], TRI_PRESS),
    S('accessory', 'upper', 1, ['hammer_curl'], HAMMER),
    S('accessory', 'upper', 1, ['triceps_extension'], TRI_EXT),
    S('accessory', 'upper', 2, ['triceps_overhead'], TRI_OH),
    S('accessory', 'upper', 2, ['biceps_curl'], ['incline-dumbbell-curl', 'preacher-curl', 'cable-curl']),
  ],
  core: [
    S('core', 'core', 0, ['core_anti_extension'], ANTI_EXT),
    S('core', 'core', 1, ['core_anti_rotation'], ANTI_ROT),
    S('core', 'core', 2, ['core_leg_raise'], ['hanging-leg-raise', 'lying-leg-raise']),
    S('core', 'core', 3, ['core_rotation', 'power_rotational'], ['cable-woodchop', 'russian-twist', 'bicycle-crunch']),
    S('core', 'core', 4, ['core_crunch'], ['cable-crunch', 'crunch']),
  ],
  upper: [
    S('main', 'upper', 0, ['chest_press_flat'], FLAT),
    S('main', 'upper', 1, ['horizontal_row'], ROW),
    S('accessory', 'upper', 2, ['overhead_press'], OHP),
    S('accessory', 'upper', 3, ['vertical_pull'], VPULL),
    S('accessory', 'upper', 4, ['lateral_raise'], LATERAL),
    S('accessory', 'upper', 5, ['biceps_curl'], CURL),
    S('accessory', 'upper', 5, ['triceps_extension'], TRI_EXT),
  ],
  push: [
    S('main', 'upper', 0, ['chest_press_flat'], FLAT),
    S('main', 'upper', 1, ['overhead_press'], OHP),
    S('accessory', 'upper', 2, ['chest_press_incline'], INCLINE),
    S('accessory', 'upper', 3, ['lateral_raise'], LATERAL),
    S('accessory', 'upper', 4, ['triceps_extension'], TRI_EXT),
    S('accessory', 'upper', 5, ['triceps_overhead'], TRI_OH),
  ],
  pull: [
    S('main', 'upper', 0, ['vertical_pull'], VPULL),
    S('main', 'upper', 1, ['horizontal_row'], ROW),
    S('accessory', 'upper', 2, ['rear_delt'], REAR),
    S('accessory', 'upper', 3, ['lat_straight_arm'], ['straight-arm-pulldown', 'dumbbell-pullover']),
    S('accessory', 'upper', 4, ['biceps_curl'], CURL),
    S('accessory', 'upper', 5, ['hammer_curl'], HAMMER),
  ],
}

const FULL_SLOTS: Slot[] = [
  S('main', 'lower', 0, ['squat'], SQUAT),
  S('main', 'upper', 1, ['chest_press_flat'], FLAT),
  S('main', 'upper', 2, ['horizontal_row'], ROW),
  S('accessory', 'lower', 3, ['hip_hinge'], HINGE),
  S('accessory', 'upper', 4, ['overhead_press'], OHP),
  S('accessory', 'upper', 5, ['vertical_pull'], VPULL),
  S('accessory', 'lower', 6, ['split_squat'], SPLIT),
]

/** Boxing power: explosive lower → rotational → upper "punch" → strength support → rounds → anti-rotation core. */
// The warm-up is never cut (jumping at max intent cold is the classic injury); the rounds outrank the third power slot,
// so a short boxing session still punches.
const BOXING_SLOTS: Slot[] = [
  S('warmup', 'cond', -1, ['conditioning', 'combat_rounds'], ['jump-rope', 'jumping-jack', 'high-knees', 'shadow-boxing'], true),
  S('power', 'lower', 0, ['power_lower', 'squat'], ['box-jump', 'broad-jump', 'jump-squat']),
  S('power', 'core', 1, ['power_rotational', 'core_rotation'], ['medicine-ball-rotational-throw', 'landmine-rotation', 'cable-woodchop', 'russian-twist']),
  S('power', 'upper', 2, ['power_upper', 'chest_press_flat'], ['landmine-punch-press', 'medicine-ball-chest-pass', 'plyometric-push-up', 'push-up']),
  S('main', 'lower', 6, ['hip_hinge', 'squat'], ['kettlebell-swing', 'romanian-deadlift', 'dumbbell-romanian-deadlift', 'goblet-squat', 'bodyweight-squat']),
  S('accessory', 'upper', 7, ['horizontal_row', 'vertical_pull'], ['dumbbell-row', 'pull-up', 'inverted-row', 'band-row']),
  S('rounds', 'cond', 1.5, ['combat_rounds'], ['heavy-bag-rounds', 'shadow-boxing'], true),
  S('core', 'core', 4, ['core_anti_rotation'], ANTI_ROT),
]

/** Athletic power: jumps and throws while fresh, then heavy compounds and core. */
const POWER_SLOTS: Slot[] = [
  S('warmup', 'cond', -1, ['conditioning', 'cardio_machine'], ['jump-rope', 'jumping-jack', 'rowing-machine', 'high-knees'], true),
  S('power', 'lower', 0, ['power_lower', 'squat'], ['box-jump', 'broad-jump', 'jump-squat']),
  S('power', 'upper', 2, ['power_upper'], ['medicine-ball-chest-pass', 'plyometric-push-up', 'landmine-punch-press', 'push-up']),
  S('main', 'lower', 1, ['squat'], ['back-squat', 'goblet-squat', 'leg-press', 'bulgarian-split-squat', 'bodyweight-squat']),
  S('main', 'upper', 3, ['overhead_press', 'chest_press_flat'], ['push-press', 'overhead-press', 'dumbbell-shoulder-press', 'pike-push-up']),
  S('main', 'lower', 4, ['hip_hinge'], ['kettlebell-swing', 'romanian-deadlift', 'dumbbell-romanian-deadlift', 'single-leg-rdl']),
  S('accessory', 'upper', 7, ['vertical_pull', 'horizontal_row'], ['pull-up', 'dumbbell-row', 'inverted-row', 'band-row']),
  S('power', 'core', 5, ['power_rotational', 'core_rotation'], ['medicine-ball-rotational-throw', 'cable-woodchop', 'landmine-rotation', 'russian-twist']),
  S('core', 'core', 8, ['core_anti_rotation', 'core_anti_extension'], ['pallof-press', 'band-pallof-press', 'plank']),
]

const MOBILITY_SLOTS: Slot[] = [
  S('mobility', 'core', 0, ['core_anti_rotation'], ['bird-dog']),
  S('mobility', 'core', 1, ['core_anti_extension'], ['dead-bug']),
  S('mobility', 'lower', 2, ['hip_thrust'], ['glute-bridge']),
  S('mobility', 'lower', 3, ['squat'], ['bodyweight-squat']),
  S('mobility', 'upper', 4, ['rear_delt'], ['prone-ytw', 'band-pull-apart']),
  S('mobility', 'lower', 5, ['split_squat'], ['bodyweight-lunge']),
  S('mobility', 'core', 6, ['core_anti_rotation'], ['side-plank']),
  S('mobility', 'upper', 7, ['lower_back'], ['superman']),
]

const CIRCUIT_SLOTS: Slot[] = [
  S('conditioning', 'cond', 0, ['conditioning'], ['jumping-jack']),
  S('conditioning', 'cond', 1, ['conditioning'], ['high-knees']),
  S('conditioning', 'cond', 2, ['conditioning'], ['mountain-climber']),
  S('conditioning', 'cond', 3, ['full_body'], ['burpee']),
  S('conditioning', 'cond', 4, ['combat_rounds', 'conditioning'], ['shadow-boxing']),
  S('conditioning', 'lower', 5, ['squat'], ['jump-squat', 'bodyweight-squat']),
  S('conditioning', 'cond', 6, ['conditioning'], ['jump-rope']),
]

/** HIIT / circuits: a short warm-up, then whole-body intervals (no barbell strength work). */
const HIIT_SLOTS: Slot[] = [
  S('warmup', 'cond', -1, ['conditioning'], ['jumping-jack', 'high-knees'], true),
  S('conditioning', 'cond', 0, ['full_body', 'conditioning'], ['burpee', 'mountain-climber']),
  S('conditioning', 'lower', 1, ['hip_hinge', 'squat'], ['kettlebell-swing', 'jump-squat', 'dumbbell-thruster', 'bodyweight-squat']),
  S('conditioning', 'cond', 2, ['conditioning'], ['mountain-climber', 'high-knees']),
  S('conditioning', 'upper', 3, ['chest_press_flat'], ['push-up']),
  S('conditioning', 'cond', 4, ['conditioning'], ['jump-rope', 'high-knees']),
  S('conditioning', 'lower', 5, ['split_squat', 'squat'], ['bodyweight-lunge', 'jump-squat']),
  S('conditioning', 'cond', 6, ['combat_rounds', 'conditioning'], ['shadow-boxing']),
]
/** Tabata: only timed moves (20 s on / 10 s off × 8 each). */
const TABATA_SLOTS: Slot[] = [
  S('warmup', 'cond', -1, ['conditioning'], ['jumping-jack'], true),
  S('conditioning', 'cond', 0, ['conditioning'], ['mountain-climber']),
  S('conditioning', 'cond', 1, ['conditioning'], ['high-knees']),
  S('conditioning', 'cond', 2, ['combat_rounds'], ['shadow-boxing']),
  S('conditioning', 'cond', 3, ['conditioning'], ['jump-rope']),
]

/** Sport-specific strength: what a strength coach programs for each sport (power, unilateral legs, shoulders…). */
const WARMUP_GENERAL = S('warmup', 'cond', -1, ['conditioning', 'cardio_machine'], ['jump-rope', 'jumping-jack', 'rowing-machine', 'high-knees'], true)
const SPORT_SLOTS: Record<'field' | 'pull' | 'rotation' | 'cycling', Slot[]> = {
  // running, football, basketball, volleyball, rugby: elastic power, single-leg strength, hamstrings, calves
  field: [
    WARMUP_GENERAL,
    S('power', 'lower', 0, ['power_lower'], ['box-jump', 'broad-jump', 'jump-squat']),
    S('main', 'lower', 1, ['split_squat'], ['bulgarian-split-squat', 'dumbbell-lunge', 'step-up', 'bodyweight-bulgarian-split-squat']),
    S('main', 'lower', 2, ['hip_hinge'], ['single-leg-rdl', 'romanian-deadlift', 'dumbbell-romanian-deadlift']),
    S('accessory', 'lower', 3, ['knee_flexion'], ['nordic-curl', 'lying-leg-curl', 'sliding-leg-curl']),
    S('accessory', 'lower', 4, ['calf_straight'], CALF),
    S('core', 'core', 5, ['core_anti_rotation'], ANTI_ROT),
    S('main', 'lower', 6, ['squat'], SQUAT),
  ],
  // swimming, climbing: pulling strength, shoulder health and a stiff trunk
  pull: [
    WARMUP_GENERAL,
    S('main', 'upper', 0, ['vertical_pull'], VPULL),
    S('main', 'upper', 1, ['horizontal_row'], ROW),
    S('accessory', 'upper', 2, ['rear_delt'], REAR),
    S('accessory', 'upper', 3, ['lat_straight_arm'], ['straight-arm-pulldown', 'dumbbell-pullover']),
    S('core', 'core', 4, ['core_anti_extension'], ANTI_EXT),
    S('accessory', 'lower', 5, ['hip_hinge'], HINGE),
    S('core', 'core', 6, ['core_rotation', 'power_rotational'], ['cable-woodchop', 'russian-twist']),
  ],
  // tennis, padel: rotational power, lateral legs, upper back
  rotation: [
    WARMUP_GENERAL,
    S('power', 'core', 0, ['power_rotational'], ['medicine-ball-rotational-throw', 'landmine-rotation', 'cable-woodchop']),
    S('power', 'lower', 1, ['power_lower'], ['broad-jump', 'box-jump', 'jump-squat']),
    S('main', 'lower', 2, ['split_squat'], SPLIT),
    S('main', 'upper', 3, ['horizontal_row'], ROW),
    S('accessory', 'upper', 4, ['rear_delt'], REAR),
    S('core', 'core', 5, ['core_anti_rotation'], ANTI_ROT),
  ],
  cycling: [
    WARMUP_GENERAL,
    S('main', 'lower', 0, ['squat'], SQUAT),
    S('main', 'lower', 1, ['split_squat'], SPLIT),
    S('main', 'lower', 2, ['hip_hinge'], HINGE),
    S('accessory', 'lower', 3, ['hip_thrust'], HIP_THRUST),
    S('core', 'core', 4, ['core_anti_extension'], ANTI_EXT),
    S('accessory', 'upper', 5, ['horizontal_row'], ROW),
  ],
}
const SPORT_GROUP: Record<Sport, keyof typeof SPORT_SLOTS | null> = {
  running: 'field',
  football: 'field',
  basketball: 'field',
  volleyball: 'field',
  rugby: 'field',
  swimming: 'pull',
  climbing: 'pull',
  tennis: 'rotation',
  cycling: 'cycling',
  crossfit: null,
}
export const SPORT_LABEL: Record<Sport, string> = {
  running: 'correr',
  football: 'fútbol',
  swimming: 'natación',
  tennis: 'tenis',
  basketball: 'baloncesto',
  volleyball: 'vóley',
  cycling: 'ciclismo',
  rugby: 'rugby',
  climbing: 'escalada',
  crossfit: 'CrossFit',
}

const MACHINE_CARDIO: Slot[] = [
  S('cardio', 'cond', 0, ['cardio_machine'], ['treadmill', 'stationary-bike', 'rowing-machine', 'elliptical']),
  S('conditioning', 'cond', 1, ['conditioning'], ['jump-rope', 'mountain-climber']),
  S('conditioning', 'cond', 2, ['full_body', 'conditioning'], ['burpee', 'medicine-ball-slam', 'high-knees']),
  S('core', 'core', 3, ['core_anti_extension'], ANTI_EXT),
]

function regionsOf(areas: WorkoutArea[]): Set<Region> {
  const r = new Set<Region>()
  for (const a of areas) {
    if (a === 'full') ['lower', 'upper', 'core'].forEach((x) => r.add(x as Region))
    else if (['legs', 'glutes', 'hamstrings', 'calves', 'lower'].includes(a)) r.add('lower')
    else if (a === 'core') r.add('core')
    else r.add('upper')
  }
  return r
}

/** Interleave the slot lists of every requested area: 1st of each, then 2nd of each… */
function areaTemplate(areas: WorkoutArea[]): Slot[] {
  const lists = areas.filter((a): a is Exclude<WorkoutArea, 'full'> => a !== 'full').map((a) => AREA_SLOTS[a])
  if (!lists.length) return FULL_SLOTS.slice()
  const out: Slot[] = []
  const longest = Math.max(...lists.map((l) => l.length))
  for (let i = 0; i < longest; i++) {
    for (const l of lists) {
      const s = l[i]
      if (s) out.push({ ...s, prio: out.length })
    }
  }
  return out
}

/* ================================================================ prescription */

interface Rx {
  sets: number
  repsMin: number
  repsMax: number
  restSec: number
  targetSeconds?: number
}

/** Truly explosive work (jumps, throws, punches): gets low reps and full recovery in a 'power' slot. */
const EXPLOSIVE_FOCI: ReadonlySet<string> = new Set(['power_lower', 'power_upper', 'power_rotational'])
const EXPLOSIVE_IDS: ReadonlySet<string> = new Set(['jump-squat', 'kettlebell-swing', 'medicine-ball-slam', 'push-press'])
const isExplosive = (ex: Exercise) => EXPLOSIVE_IDS.has(ex.id) || EXPLOSIVE_FOCI.has(focusOf(ex.id) ?? '')

const isThrow = (ex: Exercise) => ex.equipment.some((e) => e === 'medicine_ball' || e === 'landmine' || e === 'cable')

/** A power slot filled by a non-explosive fallback (push-ups, Russian twists) is trained as regular work. */
function effectiveRole(ex: Exercise, role: ComposedRole): ComposedRole {
  return role === 'power' && !isExplosive(ex) ? (ex.primary === 'core' ? 'core' : 'accessory') : role
}

function rxFor(ex: Exercise, role: ComposedRole, style: WorkoutStyle | null, goal: Goal, level: Level, quick: boolean, intervals: WorkoutSpec['intervals'] = null): Rx {
  if (intervals && role === 'conditioning') {
    const lv = LEVEL_RANK[level]
    if (intervals === 'tabata' && ex.kind === 'time') return { sets: 8, repsMin: 0, repsMax: 0, restSec: 10, targetSeconds: 20 }
    if (ex.kind === 'time') return { sets: 3, repsMin: 0, repsMax: 0, restSec: intervals === 'hiit' ? 20 : 15, targetSeconds: lv === 0 ? 30 : lv === 1 ? 40 : 45 }
    return { sets: 3, repsMin: lv === 0 ? 8 : 10, repsMax: lv === 0 ? 10 : 12, restSec: intervals === 'hiit' ? 20 : 15 }
  }
  const rx = baseRx(ex, role, style, goal, level, quick)
  // short sessions: fewer sets and tighter rests on the lifting work (explosive work keeps full recovery)
  if (quick && (role === 'main' || role === 'accessory' || role === 'core')) {
    return { ...rx, sets: Math.min(rx.sets, 3), restSec: Math.min(rx.restSec, ex.isCompound && role !== 'core' ? 75 : 60) }
  }
  return rx
}

function baseRx(ex: Exercise, role: ComposedRole, style: WorkoutStyle | null, goal: Goal, level: Level, quick: boolean): Rx {
  const lv = LEVEL_RANK[level]
  const timed = (sets: number, seconds: number, rest: number): Rx => ({ sets, repsMin: 0, repsMax: 0, restSec: rest, targetSeconds: seconds })
  switch (role) {
    case 'warmup':
      // 5 min of rope / machine; bodyweight drills (jumping jacks, shadow boxing) 3 min
      if (ex.kind === 'time') return timed(1, quick || ex.equipment.every((e) => e === 'bodyweight') ? 180 : 300, 30)
      return { sets: 1, repsMin: 10, repsMax: 15, restSec: 30 }
    case 'power': {
      const sets = lv >= 2 ? 4 : 3
      if (ex.kind === 'time') return timed(sets, 20, 60)
      if (isThrow(ex)) return { sets, repsMin: 5, repsMax: 6, restSec: ex.primary === 'core' ? 60 : 75 }
      if (ex.equipment.every((e) => e === 'bodyweight' || e === 'box') && ex.primary === 'chest') return { sets, repsMin: 4, repsMax: 6, restSec: 90 }
      return { sets, repsMin: 3, repsMax: 5, restSec: 90 }
    }
    case 'rounds':
      // short sessions keep the rounds (2–3 × 2 min) rather than dropping them
      if (quick) return timed(lv === 0 ? 2 : 3, 120, 45)
      return timed(lv === 0 ? 3 : 4, lv === 0 ? 120 : 180, 60)
    case 'cardio':
      return timed(1, 900, 60)
    case 'conditioning': {
      const circuit = style === 'cardio' || style === 'fat_loss'
      if (ex.kind === 'time') return timed(3, lv === 0 ? 30 : lv === 1 ? 40 : 45, circuit ? 20 : 30)
      if (ex.kind === 'reps') return { sets: 3, repsMin: lv === 0 ? 8 : 10, repsMax: lv === 0 ? 10 : 12, restSec: circuit ? 20 : 30 }
      return { sets: 3, repsMin: 10, repsMax: 12, restSec: 45 }
    }
    case 'mobility':
      if (ex.kind === 'time') return timed(2, 30, 20)
      return { sets: 2, repsMin: 10, repsMax: 12, restSec: 20 }
    case 'main':
    case 'accessory':
    case 'core': {
      if (style === 'boxing' || style === 'power') {
        if (role === 'main') return { sets: 3, repsMin: 5, repsMax: 6, restSec: 120 }
        const t = prescribe(ex, 'strength', level, false)
        return role === 'core' ? { ...t, sets: 3 } : { ...t, sets: Math.min(t.sets, 3) }
      }
      if (style === 'endurance') {
        const t = prescribe(ex, 'fat_loss', level, role === 'main')
        if (ex.kind === 'time') return { ...t, restSec: 30 }
        return { ...t, sets: role === 'main' ? 3 : 2, repsMin: 15, repsMax: 20, restSec: role === 'main' ? 45 : 30 }
      }
      return prescribe(ex, goal, level, role === 'main')
    }
  }
}

/** Seconds a prescribed item takes: work + rest per set + a transition. */
function itemSeconds(it: Rx, ex: Exercise): number {
  const work = it.targetSeconds ?? (ex.kind === 'reps' || ex.kind === 'weight_reps' ? Math.max(20, Math.round(((it.repsMin + it.repsMax) / 2) * 3)) : 30)
  return it.sets * (work + it.restSec) + 45
}

/* ================================================================ labels */

const AREA_LABEL: Record<WorkoutArea, string> = {
  full: 'Full body',
  upper: 'Tren superior',
  lower: 'Tren inferior',
  push: 'Empuje',
  pull: 'Tirón',
  legs: 'Pierna',
  glutes: 'Glúteo',
  hamstrings: 'Femoral',
  calves: 'Pantorrilla',
  chest: 'Pecho',
  back: 'Espalda',
  shoulders: 'Hombro',
  arms: 'Brazos',
  biceps: 'Bíceps',
  triceps: 'Tríceps',
  core: 'Core',
}

const STYLE_LABEL: Record<WorkoutStyle, string> = {
  boxing: 'Potencia para boxeo',
  power: 'Potencia',
  strength: 'Fuerza',
  muscle: 'Hipertrofia',
  endurance: 'Resistencia',
  mobility: 'Movilidad',
  cardio: 'Cardio',
  fat_loss: 'Quema grasa',
}

function joinAreas(areas: WorkoutArea[]): string {
  const labels = areas.map((a, i) => (i === 0 ? AREA_LABEL[a] : AREA_LABEL[a] === 'Full body' ? 'full body' : AREA_LABEL[a].toLowerCase()))
  if (labels.length <= 1) return labels[0] ?? ''
  return `${labels.slice(0, -1).join(', ')} y ${labels[labels.length - 1]}`
}

const INTERVAL_LABEL = { hiit: 'HIIT', tabata: 'Tabata', circuit: 'Circuito' } as const

function nameFor(spec: WorkoutSpec, style: WorkoutStyle | null, minutes: number): string {
  const areaText = spec.areas.length ? joinAreas(spec.areas) : ''
  let base: string
  if (spec.sport && spec.sport !== 'crossfit') base = `${style === 'power' ? 'Potencia y fuerza' : 'Fuerza'} para ${SPORT_LABEL[spec.sport]}`
  else if (spec.intervals) base = areaText ? `${INTERVAL_LABEL[spec.intervals]} de ${areaText.toLowerCase()}` : spec.sport === 'crossfit' ? 'Circuito estilo CrossFit' : INTERVAL_LABEL[spec.intervals]
  else if (style === 'boxing') base = STYLE_LABEL.boxing
  else if (style === 'power') base = areaText ? `Potencia de ${areaText.toLowerCase()}` : 'Potencia atlética'
  else if (style && areaText) base = `${areaText} · ${STYLE_LABEL[style]}`
  else if (style) base = style === 'cardio' && spec.equipment?.label === 'sin equipo' ? 'Cardio sin equipo' : STYLE_LABEL[style]
  else base = areaText || 'Full body'
  return `${base} · ${minutes} min`.slice(0, 60)
}

const ROLE_TEXT: Partial<Record<ComposedRole, string>> = {
  warmup: 'calentamiento',
  power: 'explosivos con el cuerpo fresco',
  main: 'básicos pesados',
  accessory: 'accesorios',
  rounds: 'rounds',
  conditioning: 'acondicionamiento',
  cardio: 'cardio continuo',
  core: 'core',
  mobility: 'movilidad activa',
}

function rationaleFor(style: WorkoutStyle | null, items: ComposedItem[], minutes: number, eqLabel: string, spec?: WorkoutSpec): string {
  const roles: ComposedRole[] = []
  for (const it of items) if (!roles.includes(it.role)) roles.push(it.role)
  const flow = roles.map((r) => ROLE_TEXT[r]).filter(Boolean).join(' → ')
  const group = spec?.sport ? SPORT_GROUP[spec.sport] : null
  const lead = group
    ? group === 'field'
      ? `Para ${SPORT_LABEL[spec!.sport!]}: saltos con el cuerpo fresco, fuerza a una pierna, femorales y pantorrillas (velocidad y prevención).`
      : group === 'pull'
        ? `Para ${SPORT_LABEL[spec!.sport!]}: tirones fuertes, hombros sanos y un tronco firme.`
        : group === 'rotation'
          ? `Para ${SPORT_LABEL[spec!.sport!]}: potencia de rotación, piernas laterales y espalda alta.`
          : `Para ${SPORT_LABEL[spec!.sport!]}: pierna fuerte y estable, cadera y core.`
    : spec?.intervals === 'tabata'
      ? 'Tabata: 20 s a tope y 10 s de pausa, 8 veces por ejercicio.'
      : spec?.intervals
        ? 'Intervalos: trabajo intenso de todo el cuerpo con pausas cortas, sin cargas pesadas.'
        : style === 'boxing'
      ? 'Potencia para boxeo: saltos y lanzamientos primero, luego golpe y rotación, rounds y core anti-rotación.'
      : style === 'power'
        ? 'Potencia: lo explosivo va primero, cuando estás fresco; luego fuerza y core.'
        : style === 'mobility'
          ? 'Movilidad y control: movimientos suaves, sin carga, para soltar cadera, hombros y columna.'
          : style === 'cardio'
            ? 'Cardio: intervalos de trabajo con descansos cortos.'
            : `Orden: ${flow}.`
  return `${lead} ${items.length} ejercicios · ~${minutes} min · ${eqLabel}.`
}

/* ================================================================ composer */

const EXCLUDE_LABEL: Partial<Record<Equipment, string>> = { dumbbell: 'mancuernas', barbell: 'barra', machine: 'máquinas', cable: 'poleas', kettlebell: 'kettlebell' }

function allowedFor(spec: WorkoutSpec, profileEq: EquipmentProfile): { set: Set<Equipment>; label: string } {
  let set: Set<Equipment>
  let label: string
  if (spec.equipment) {
    set = new Set(spec.equipment.allowed)
    label = spec.equipment.label
  } else {
    set = new Set(PROFILE_EQUIPMENT[profileEq] ?? ALL_EQUIPMENT)
    label = profileEq === 'gym' ? 'en el gym' : profileEq === 'bodyweight' ? 'sin equipo' : 'en casa'
  }
  const ex = spec.exclude ?? []
  if (ex.length) {
    for (const e of ex) set.delete(e)
    set.add('bodyweight')
    const named = ex.map((e) => EXCLUDE_LABEL[e]).filter((x): x is string => !!x)
    if (named.length) label = `${label}, sin ${[...new Set(named)].join(' ni ')}`
  }
  return { set, label }
}

/** Default style when the text names none: the profile goal, or regular hypertrophy work. */
function goalOf(style: WorkoutStyle | null, profileGoal: Goal | undefined): Goal {
  switch (style) {
    case 'strength':
    case 'boxing':
    case 'power':
      return 'strength'
    case 'muscle':
      return 'muscle'
    case 'fat_loss':
    case 'cardio':
    case 'endurance':
      return 'fat_loss'
    case 'mobility':
      return 'health'
    default:
      return profileGoal ?? 'muscle'
  }
}

function templateFor(style: WorkoutStyle | null, spec: WorkoutSpec, allowed: Set<Equipment>, budget: number): Slot[] {
  const t = baseTemplate(style, spec, allowed, budget)
  if (!spec.noCardio) return t
  const kept = t.filter((s) => s.role !== 'conditioning' && s.role !== 'cardio')
  return kept.length >= 3 ? kept : areaTemplate(spec.areas.length ? spec.areas : ['full'])
}

function baseTemplate(style: WorkoutStyle | null, spec: WorkoutSpec, allowed: Set<Equipment>, budget: number): Slot[] {
  const hasMachines = allowed.has('machine')
  const group = spec.sport ? SPORT_GROUP[spec.sport] : null
  if (group && style !== 'boxing') return SPORT_SLOTS[group]
  // HIIT / tabata / circuits are intervals, not barbell strength work
  if (spec.intervals && (!spec.areas.length || spec.areas.includes('full'))) return spec.intervals === 'tabata' ? TABATA_SLOTS : HIIT_SLOTS
  if (style === 'boxing') return BOXING_SLOTS
  if (style === 'power') {
    if (!spec.areas.length || spec.areas.includes('full')) return POWER_SLOTS
    const regions = regionsOf(spec.areas)
    // "potencia de piernas": the power blocks of those regions, then regular work for the named areas
    const kept = POWER_SLOTS.filter((s) => s.region === 'cond' || regions.has(s.region))
    const support = areaTemplate(spec.areas).map((s) => ({ ...s, role: s.role === 'main' ? ('accessory' as ComposedRole) : s.role, prio: 20 + s.prio }))
    return kept.length >= 3 ? [...kept, ...support] : POWER_SLOTS
  }
  if (style === 'mobility') return MOBILITY_SLOTS
  if (style === 'cardio' && !spec.areas.length) return hasMachines ? MACHINE_CARDIO : CIRCUIT_SLOTS
  const slots = spec.areas.length ? areaTemplate(spec.areas) : FULL_SLOTS.slice()
  const extra: Slot[] = []
  if ((style === 'fat_loss' || style === 'endurance' || style === 'cardio') && !spec.areas.includes('core')) {
    extra.push(S('conditioning', 'cond', 2.5, ['conditioning', 'full_body'], CONDITIONING))
  }
  if (!spec.areas.includes('core') && budget >= 30 * 60) extra.push(S('core', 'core', 50, ['core_anti_extension', 'core_anti_rotation'], [...ANTI_EXT, ...ANTI_ROT]))
  if (budget >= 55 * 60 && hasMachines && style !== 'strength') extra.unshift(S('warmup', 'cond', 60, ['cardio_machine'], ['rowing-machine', 'stationary-bike', 'elliptical']))
  return [...extra.filter((s) => s.role === 'warmup'), ...slots, ...extra.filter((s) => s.role !== 'warmup')]
}

/** Easier variants that never stand in for a power / sport pressing slot. */
const REGRESSIONS: ReadonlySet<string> = new Set(['knee-push-up', 'incline-push-up', 'wall-push-up', 'bench-dips'])

const ROLE_ORDER: Record<ComposedRole, number> = { warmup: 0, power: 1, main: 2, accessory: 3, mobility: 3, cardio: 2, rounds: 4, conditioning: 5, core: 6 }

/**
 * Compose a session from a Spanish request. Returns null when the text is not a workout request (unless ctx.force).
 * The result references built-in exercises only and is always doable with the resolved equipment.
 */
export function composeWorkout(request: string, ctx: ComposeContext = {}): ComposedWorkout | null {
  const profileEq: EquipmentProfile = ctx.equipment ?? ctx.profile?.equipment ?? 'gym'
  const spec = parseWorkoutRequest(request, profileEq, ctx.force === true)
  if (!spec) return null
  const level: Level = spec.level ?? ctx.profile?.level ?? 'intermediate'
  const style = spec.style
  const goal = goalOf(style, ctx.profile?.goal)
  const resolved = allowedFor(spec, profileEq)
  const allowed = resolved.set
  const eqLabel = style === 'mobility' ? 'sin carga' : resolved.label
  const minutesTarget = spec.minutes ?? (spec.quick ? 25 : style === 'mobility' ? 20 : 45)
  const budget = minutesTarget * 60
  const template = templateFor(style, spec, allowed, budget)

  const used = new Set<string>()
  const doable = (e: Exercise) => e.equipment.every((q) => allowed.has(q))
  // explosive work may sit one level above the user's (a plyometric push-up for an intermediate)
  const levelOk = (e: Exercise, role: ComposedRole, strict: boolean) => {
    const lv = LEVEL_RANK[level]
    const cap = role === 'power' ? Math.min(2, lv + 1) : strict ? lv : Math.max(lv, 1)
    return LEVEL_RANK[e.level] <= cap
  }
  // a power / sport request never gets regressions (knee push-ups) as its pressing work
  const athletic = style === 'power' || style === 'boxing' || !!spec.sport
  const regressionOk = (e: Exercise) => !athletic || !REGRESSIONS.has(e.id)
  const pick = (slot: Slot): Exercise | undefined => {
    for (const strict of [true, false]) {
      const ok = (e: Exercise | undefined): e is Exercise => !!e && !used.has(e.id) && doable(e) && levelOk(e, slot.role, strict) && regressionOk(e)
      for (const id of slot.prefer) {
        const e = getBuiltinExercise(id)
        if (ok(e)) return e
      }
      for (const f of slot.foci) {
        const e = EXERCISES.find((x) => focusOf(x.id) === f && ok(x))
        if (e) return e
      }
      // focus-aware substitute for the slot's reference exercise
      if (slot.prefer[0]) {
        const e = relatedExercises(slot.prefer[0], EXERCISES, undefined, 12).find((x) => ok(x))
        if (e) return e
      }
    }
    return undefined
  }

  type Pick = { slot: Slot; role: ComposedRole; order: number; ex: Exercise; rx: Rx }
  const picks: Pick[] = []
  template
    .map((slot, order) => ({ slot, order }))
    .sort((a, b) => a.slot.prio - b.slot.prio || a.order - b.order)
    .forEach(({ slot, order }) => {
      const ex = pick(slot)
      if (!ex) return
      used.add(ex.id)
      const role = effectiveRole(ex, slot.role)
      picks.push({ slot, role, order, ex, rx: rxFor(ex, role, style, goal, level, spec.quick || minutesTarget <= 35, spec.intervals ?? null) })
    })
  if (!picks.length) return null

  // keep the most important picks that fit the time budget (3–8 exercises)
  const MAX_ITEMS = 8
  const MIN_ITEMS = Math.min(3, picks.length)
  const chosen: Pick[] = []
  let total = 0
  // must-keep blocks (warm-up, the sport's own block) reserve their time first
  const reserved = picks.filter((p) => p.slot.keep).reduce((acc, p) => acc + itemSeconds({ ...p.rx, sets: Math.min(p.rx.sets, 2) }, p.ex), 0)
  const tabata = spec.intervals === 'tabata'
  for (const p of picks) {
    if (chosen.length >= MAX_ITEMS) break
    const keep = !!p.slot.keep
    const room = budget * 1.08 - (keep ? 0 : reserved - chosen.filter((x) => x.slot.keep).reduce((acc, x) => acc + itemSeconds({ ...x.rx, sets: Math.min(x.rx.sets, 2) }, x.ex), 0))
    // an important block that does not fit whole is shortened (down to 2 sets) before it is dropped (a tabata block stays whole)
    let rx = p.rx
    while ((keep || chosen.length >= MIN_ITEMS) && total + itemSeconds(rx, p.ex) > room && rx.sets > 2 && !(tabata && p.role === 'conditioning')) rx = { ...rx, sets: rx.sets - 1 }
    const t = itemSeconds(rx, p.ex)
    if (keep || chosen.length < MIN_ITEMS || total + t <= room) {
      p.rx = rx
      chosen.push(p)
      total += t
    }
  }
  // "menos ejercicios": drop the least important ones (the time goes to more sets below)
  if (spec.fewer && chosen.length > 3) {
    const drop = chosen
      .filter((p) => !p.slot.keep)
      .sort((a, b) => b.slot.prio - a.slot.prio || b.order - a.order)
      .slice(0, Math.min(2, chosen.length - 3))
    for (const d of drop) chosen.splice(chosen.indexOf(d), 1)
    total = chosen.reduce((acc, p) => acc + itemSeconds(p.rx, p.ex), 0)
  }

  // machine cardio fills the remaining time
  for (const p of chosen) {
    if (p.role !== 'cardio') continue
    const others = chosen.filter((x) => x !== p).reduce((acc, x) => acc + itemSeconds(x.rx, x.ex), 0)
    const secs = Math.max(600, Math.min(3600, Math.round((budget - others - 105) / 60) * 60))
    p.rx = { ...p.rx, targetSeconds: secs }
  }
  total = chosen.reduce((acc, p) => acc + itemSeconds(p.rx, p.ex), 0)

  // trim sets when over budget (accessories first), add sets when well under (main lifts and rounds first)
  const TRIM_ORDER: ComposedRole[] = ['accessory', 'conditioning', 'core', 'mobility', 'rounds', 'power', 'main']
  for (let guard = 0; total > budget * 1.12 && guard < 40; guard++) {
    let target: Pick | undefined
    for (const r of TRIM_ORDER) {
      target = chosen.filter((p) => p.role === r && p.rx.sets > 2 && !(tabata && r === 'conditioning')).sort((a, b) => b.rx.sets - a.rx.sets || b.order - a.order)[0]
      if (target) break
    }
    if (!target) break
    target.rx = { ...target.rx, sets: target.rx.sets - 1 }
    total = chosen.reduce((acc, p) => acc + itemSeconds(p.rx, p.ex), 0)
  }
  const GROW_ORDER: ComposedRole[] = ['main', 'rounds', 'power', 'accessory', 'conditioning', 'mobility', 'core']
  for (let guard = 0; total < budget * 0.85 && guard < 40; guard++) {
    let target: Pick | undefined
    for (const r of GROW_ORDER) {
      target = chosen.filter((p) => p.role === r && !(tabata && r === 'conditioning') && p.rx.sets < (r === 'main' && p.ex.kind === 'weight_reps' ? 5 : 4)).sort((a, b) => a.rx.sets - b.rx.sets || a.order - b.order)[0]
      if (target) break
    }
    if (!target) break
    const next = { ...target.rx, sets: target.rx.sets + 1 }
    if (total - itemSeconds(target.rx, target.ex) + itemSeconds(next, target.ex) > budget * 1.1) break
    target.rx = next
    total = chosen.reduce((acc, p) => acc + itemSeconds(p.rx, p.ex), 0)
  }

  chosen.sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || Number(b.ex.isCompound) - Number(a.ex.isCompound) || a.order - b.order)
  // the warm-up and sport blocks keep their template order (warm-up → power → … → rounds → core)
  if (style === 'boxing' || style === 'power' || style === 'mobility' || spec.intervals || spec.sport || (style === 'cardio' && !spec.areas.length)) chosen.sort((a, b) => a.order - b.order)

  const items: ComposedItem[] = chosen.map(({ ex, rx, role }) => ({
    exerciseId: ex.id,
    sets: rx.sets,
    repsMin: rx.repsMin,
    repsMax: Math.max(rx.repsMin, rx.repsMax),
    restSec: rx.restSec,
    ...(rx.targetSeconds !== undefined ? { targetSeconds: rx.targetSeconds } : {}),
    role,
  }))
  const minutes = Math.max(5, Math.round(total / 60))
  const muscles: string[] = []
  for (const { ex, role } of chosen) {
    if (role === 'warmup') continue
    const label = MUSCLE_LABEL[ex.primary]
    if (!muscles.includes(label)) muscles.push(label)
  }
  return {
    name: nameFor(spec, style, minutes),
    focus: muscles.slice(0, 3).join(' · '),
    minutes,
    items,
    rationale: rationaleFor(style, items, minutes, eqLabel, spec),
    spec,
  }
}

/** Estimated minutes of a list of items (work + rest + transitions), same model the composer uses. */
export function estimateMinutes(items: { exerciseId: string; sets: number; repsMin: number; repsMax: number; restSec: number; targetSeconds?: number }[], lookup: (id: string) => Exercise | undefined = getBuiltinExercise): number {
  let total = 0
  for (const it of items) {
    const ex = lookup(it.exerciseId)
    total += ex ? itemSeconds(it, ex) : it.sets * (30 + it.restSec) + 45
  }
  return Math.max(5, Math.round(total / 60))
}

/** Short Spanish title for a request ("Potencia para boxeo", "Pecho y tríceps"), without the duration. */
export function titleForRequest(request: string, profileEq: EquipmentProfile = 'gym'): string {
  const spec = parseWorkoutRequest(request, profileEq, true)
  if (!spec || (spec.style === null && spec.areas.length === 0)) return 'Entreno a tu medida'
  return nameFor(spec, spec.style, 0).replace(/ · 0 min$/, '')
}

/** Equipment pieces a composed workout needs (for summaries: "Necesitas: Cajón, Balón medicinal"). */
export function equipmentNeeded(items: { exerciseId: string }[]): Equipment[] {
  const out: Equipment[] = []
  for (const it of items) for (const e of getBuiltinExercise(it.exerciseId)?.equipment ?? []) if (!out.includes(e)) out.push(e)
  return out
}
