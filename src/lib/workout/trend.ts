/** Compares a just-logged set with the previous one (pure; feeds the "subiste peso" style phrases). */
import type { ExerciseKind, SetLog } from '../types'

export interface SetValuesLike {
  weight: number | null
  reps: number | null
  seconds: number | null
}

const isPos = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

export type SetTrend = { heavier: boolean; moreReps: boolean }

/**
 * How a just-logged set compares with the previous one of the same exercise (this session), or with the
 * last session when it is the first set. Only weight × reps exercises can be "heavier".
 */
export function compareToPrevious(
  logged: Pick<SetLog, 'weight' | 'reps'>,
  earlier: Pick<SetLog, 'weight' | 'reps'>[],
  lastSession: Partial<SetValuesLike> | null,
  kind: ExerciseKind,
): SetTrend {
  const none = { heavier: false, moreReps: false }
  if (kind === 'time') return none
  const prev = earlier.length ? earlier[earlier.length - 1] : lastSession
  if (!prev) return none
  const pw = isPos(prev.weight) ? prev.weight : null
  const pr = isPos(prev.reps) ? prev.reps : null
  if (kind === 'weight_reps' && isPos(logged.weight) && pw !== null && logged.weight > pw && isPos(logged.reps)) return { heavier: true, moreReps: false }
  const sameLoad = kind !== 'weight_reps' || !isPos(logged.weight) || pw === null || logged.weight >= pw
  if (sameLoad && isPos(logged.reps) && pr !== null && logged.reps > pr) return { heavier: false, moreReps: true }
  return none
}
