/** Shared types of the "friend" persona layer (pure: no React, no store). */

export type Tone = 'friend' | 'neutral'

/** Everything the app says to the user outside fixed UI labels. */
export type Moment =
  | 'greeting'
  | 'hello'
  | 'thanks'
  | 'workout_start'
  | 'exercise_start'
  | 'set_logged'
  | 'set_logged_heavier'
  | 'set_logged_more_reps'
  | 'set_pr'
  | 'last_set_of_exercise'
  | 'rest_start'
  | 'rest_ending'
  | 'rest_done'
  | 'rest_skipped'
  | 'next_exercise'
  | 'last_exercise'
  | 'workout_done'
  | 'undo'
  | 'skipped'
  | 'swap_done'
  | 'exercise_added'
  | 'no_session'
  | 'unknown_voice'
  | 'offline'
  | 'ai_down'
  | 'ai_off'
  | 'ai_limit'
  | 'plan_built'
  | 'saved'
  | 'ok'

export const MOMENTS: readonly Moment[] = [
  'greeting',
  'hello',
  'thanks',
  'workout_start',
  'exercise_start',
  'set_logged',
  'set_logged_heavier',
  'set_logged_more_reps',
  'set_pr',
  'last_set_of_exercise',
  'rest_start',
  'rest_ending',
  'rest_done',
  'rest_skipped',
  'next_exercise',
  'last_exercise',
  'workout_done',
  'undo',
  'skipped',
  'swap_done',
  'exercise_added',
  'no_session',
  'unknown_voice',
  'offline',
  'ai_down',
  'ai_off',
  'ai_limit',
  'plan_built',
  'saved',
  'ok',
]

/** Context a phrase can use. Every field is optional: phrases must read well without it. */
export interface PersonaCtx {
  /** First name of the user. */
  name?: string
  exercise?: string
  /** Formatted set, e.g. '70 kg × 8' (kept in toasts so the numbers are always visible). */
  label?: string
  weight?: number | null
  reps?: number | null
  seconds?: number | null
  unit?: 'kg' | 'lb'
  /** 1-based number of the set just logged / the next set. */
  setNumber?: number
  totalSets?: number
  nextExercise?: string
  /** Previous exercise name (swap). */
  from?: string
  /** Shorter neutral copy for toasts (exercise_added). */
  short?: boolean
  /** Workout summary. */
  sets?: number
  minutes?: number
  /** Already formatted duration (neutral copy), e.g. '42 min'. */
  duration?: string
  prs?: number
  routine?: string
  exercises?: number
  /** Local hour 0-23 (greeting). */
  hour?: number
  /** Text that follows (help list, tool summary, formatted detail…). */
  help?: string
  detail?: string
  /** Daily AI cap (ai_limit). */
  cap?: number
  /** Human rest duration, e.g. '1:30 min' (rest_start from a command). */
  restLabel?: string
  /** What the user wrote/said: if it touches health topics the persona is bypassed. */
  userText?: string
  /** Force the plain tone (errors that block the user, lost data…). */
  serious?: boolean
}

/** What a phrase returns: a display text and a shorter text fit for TTS. */
export interface Line {
  /** Shown to the user. May carry '✓', numbers and units. Empty = "say nothing". */
  text: string
  /** Speakable: no emoji/markdown, units spelled out. */
  spoken: string
  /** Notification title (rest_done only). */
  title?: string
  /** Notification body (rest_done only). */
  body?: string
}

export type Variant = string | { t: string; s?: string; title?: string; body?: string }

export type Rng = () => number
