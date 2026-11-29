/** App-facing helpers: the persona bound to the user's tone setting (Settings.coachTone). */
import { useApp } from '@/store/app'
import { persona, resolveTone, type Line, type Moment, type PersonaCtx, type Tone } from './index'

let turnSerious = false

/** Marks the whole current agent turn as health-sensitive: every line (tool summaries included) goes neutral. */
export function setTurnSerious(v: boolean): void {
  turnSerious = v
}

/** Current tone ('friend' unless the user chose the serious one or the turn is sensitive). */
export function currentTone(): Tone {
  if (turnSerious) return 'neutral'
  return resolveTone(useApp.getState().settings.coachTone)
}

/** The phrase for `moment` in the user's tone. */
export function say(moment: Moment, ctx: PersonaCtx = {}): Line {
  return persona.line(moment, ctx, currentTone())
}
