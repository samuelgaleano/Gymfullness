/** App-facing helpers: the persona bound to the user's tone setting (Settings.coachTone). */
import { useApp } from '@/store/app'
import { persona, resolveTone, type Line, type Moment, type PersonaCtx, type Tone } from './index'

/** Current tone ('friend' unless the user chose the serious one). */
export function currentTone(): Tone {
  return resolveTone(useApp.getState().settings.coachTone)
}

/** The phrase for `moment` in the user's tone. */
export function say(moment: Moment, ctx: PersonaCtx = {}): Line {
  return persona.line(moment, ctx, currentTone())
}
