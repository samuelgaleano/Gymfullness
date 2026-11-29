/**
 * Persona layer: "friend" (default) or "neutral" voice for everything the app says outside fixed labels.
 * Pure: no React, no store. `createPersona({ rng })` makes phrase rotation deterministic for tests;
 * `persona` is the shared instance (Math.random). The tone comes from Settings.coachTone (see runtime.ts).
 */
import { BANKS, SILENT_WHEN_NEUTRAL, type R } from './banks'
import { createRotator, seededRng } from './rotate'
import { isSensitive } from './safety'
import { toSpeakable } from './spoken'
import { MOMENTS, type Line, type Moment, type PersonaCtx, type Rng, type Tone, type Variant } from './types'

export { MOMENTS, seededRng, isSensitive, toSpeakable }
export type { Line, Moment, PersonaCtx, Rng, Tone }

/** Anything but an explicit 'neutral' is the friend voice (undefined, corrupt data, old backups). */
export function resolveTone(v: unknown): Tone {
  return v === 'neutral' ? 'neutral' : 'friend'
}

const str = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const BAD = /\b(undefined|NaN|null)\b/g

function fmtNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100).replace('.', ',')
}

function labelOf(c: PersonaCtx): string {
  const given = str(c.label)
  if (given && !/^[–—-]+$/.test(given)) return given
  if (given) return ''
  const w = num(c.weight)
  const reps = num(c.reps)
  const sec = num(c.seconds)
  const unit = c.unit === 'lb' ? 'lb' : 'kg'
  if (sec && sec > 0) return `${fmtNum(sec)} s`
  if (w && w > 0 && reps && reps > 0) return `${fmtNum(w)} ${unit} × ${reps}`
  if (reps && reps > 0) return `${reps} ${reps === 1 ? 'rep' : 'reps'}`
  if (w && w > 0) return `${fmtNum(w)} ${unit}`
  return ''
}

/** Lower-cases the first letter of an exercise name for mid-sentence use (proper names and acronyms stay). */
const KEEP_CAPS = /^(Pallof|Smith|Zottman|Arnold|Jefferson|Pendlay|Superman|Thruster|Swing|Face|Hip|Bird|Mountain|Jumping|Pullover|Y-T-W)\b/
export function lowerFirst(name: string): string {
  if (!name || KEEP_CAPS.test(name) || /^[A-ZÁÉÍÓÚÑ]{2,}\b/.test(name)) return name
  return name[0].toLowerCase() + name.slice(1)
}

function resolve(c: PersonaCtx): R {
  const name = str(c.name).split(' ')[0]
  const hour = num(c.hour)
  return {
    nick: name || 'parce',
    hasName: !!name,
    ex: str(c.exercise) || 'el ejercicio',
    exl: lowerFirst(str(c.exercise) || 'el ejercicio'),
    nextl: lowerFirst(str(c.nextExercise) || 'el siguiente ejercicio'),
    label: labelOf(c),
    n: num(c.setNumber),
    total: num(c.totalSets),
    next: str(c.nextExercise) || 'el siguiente ejercicio',
    from: str(c.from),
    sets: num(c.sets),
    minutes: num(c.minutes),
    prs: Math.max(0, num(c.prs) ?? 0),
    routine: str(c.routine),
    count: num(c.exercises),
    hour: hour === null ? new Date().getHours() : Math.min(23, Math.max(0, Math.floor(hour))),
    help: str(c.help),
    detail: str(c.detail),
    cap: num(c.cap),
    restLabel: str(c.restLabel),
    seconds: num(c.seconds),
    short: c.short === true,
    duration: str(c.duration),
  }
}

/** Collapses double spaces and dangling separators left by empty placeholders. */
function tidy(text: string): string {
  return text
    .replace(BAD, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s*[·,:]\s*$/, '')
    .trim()
}

function toLine(v: Variant): Line {
  if (typeof v === 'string') {
    const text = tidy(v)
    return { text, spoken: toSpeakable(text) }
  }
  const text = tidy(v.t)
  const line: Line = { text, spoken: toSpeakable(tidy(v.s ?? v.t)) }
  if (v.title) line.title = tidy(v.title)
  if (v.body) line.body = tidy(v.body)
  return line
}

export interface PersonaOptions {
  rng?: Rng
  tone?: Tone
}

export function createPersona(options: PersonaOptions = {}) {
  let rot = createRotator(options.rng)
  const defaultTone = options.tone ?? 'friend'
  return {
    /**
     * The phrase for a moment. Friend tone rotates through the bank (never the same variant twice in a row);
     * neutral returns the previous plain copy. Health-sensitive or `serious` contexts always get neutral.
     * An empty `text` means "say nothing" (moments the neutral voice never had).
     */
    line(moment: Moment, ctx: PersonaCtx = {}, tone: Tone = defaultTone): Line {
      const bank = BANKS[moment]
      const r = resolve(ctx)
      const bypass = ctx.serious === true || isSensitive(ctx.userText)
      if (tone === 'neutral' || bypass) return toLine(bank.neutral(r))
      const list = bank.friend(r)
      const i = rot.pick(`${moment}:${list.length}`, list.length)
      return toLine(list[i])
    },
    /** Restarts the rotation (and optionally the RNG). */
    reset(rng?: Rng): void {
      rot = createRotator(rng ?? options.rng)
    },
  }
}

export type Persona = ReturnType<typeof createPersona>

/** Shared instance used by the app. */
export const persona: Persona = createPersona()

/** Number of friend variants a moment has for a context (tests). */
export function variantCount(moment: Moment, ctx: PersonaCtx = {}): number {
  return BANKS[moment].friend(resolve(ctx)).length
}

export const isEmptyLine = (l: Line): boolean => l.text === ''

/** Neutral moments that were silent before this layer existed. */
export const isSilentWhenNeutral = (m: Moment): boolean => SILENT_WHEN_NEUTRAL.has(m)

/** Adds the final period neutral tool summaries had ('Serie deshecha' → 'Serie deshecha.'). */
export function withPeriod(text: string): string {
  const t = text.trim()
  return !t || /[.!?…✓)»]$/.test(t) ? t : `${t}.`
}

/** Which set-logged phrase fits: PR > last set of the exercise > heavier > more reps > generic. */
export function pickSetMoment(f: { isPR?: boolean; exerciseCompleted?: boolean; heavier?: boolean; moreReps?: boolean }): Moment {
  if (f.isPR) return 'set_pr'
  if (f.exerciseCompleted) return 'last_set_of_exercise'
  if (f.heavier) return 'set_logged_heavier'
  if (f.moreReps) return 'set_logged_more_reps'
  return 'set_logged'
}
