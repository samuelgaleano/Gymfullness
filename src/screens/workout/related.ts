import { EQUIPMENT_LABEL, focusLabelOf, focusOf } from '@/data/exercises'
import { relatedExercises } from '@/lib/recommend'
import type { EquipmentProfile, Exercise } from '@/lib/types'

/** Minimum horizontal travel (px) for the header swipe that opens «Similares». */
export const SWIPE_MIN_PX = 40

/**
 * True when a pointer gesture is a deliberate horizontal swipe: at least SWIPE_MIN_PX sideways and
 * clearly more horizontal than vertical (so vertical scrolling never opens the list).
 */
export function isHorizontalSwipe(dx: number, dy: number): boolean {
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (!Number.isFinite(ax) || !Number.isFinite(ay)) return false
  return ax >= SWIPE_MIN_PX && ax > ay * 1.5
}

/**
 * Short equipment hint for a row («Barra», «Máquina», «Peso corporal»…). The bench is an accessory,
 * so it only names the exercise when nothing else is required.
 */
export function equipmentHint(ex: Pick<Exercise, 'equipment'>): string {
  const list = ex.equipment ?? []
  const main = list.find((e) => e !== 'bench') ?? list[0]
  return main ? EQUIPMENT_LABEL[main] : EQUIPMENT_LABEL.bodyweight
}

/**
 * Caption shown once at the top of the list, e.g. «Mismo enfoque · Press plano». When `options` are
 * given it only claims «Mismo enfoque» if EVERY row shares the exercise's focus; a list that had to
 * borrow from another focus (hammer curl → regular curls) is captioned «Ejercicios parecidos».
 */
export function relatedCaption(exerciseId: string | undefined, options?: readonly Pick<Exercise, 'id'>[]): string {
  const label = exerciseId ? focusLabelOf(exerciseId) : undefined
  if (!label || !exerciseId) return 'Ejercicios parecidos'
  const focus = focusOf(exerciseId)
  if (options && options.some((o) => focusOf(o.id) !== focus)) return 'Ejercicios parecidos'
  return `Mismo enfoque · ${label}`
}

/**
 * Up to `limit` quick substitutes with the same focus, doable with the user's equipment and not
 * already in the session (the exercise itself is never returned).
 */
export function pickRelated(
  exerciseId: string | undefined,
  all: Exercise[],
  equipment: EquipmentProfile | undefined,
  excludeIds: readonly string[] = [],
  limit = 3,
): Exercise[] {
  if (!exerciseId || limit <= 0) return []
  const exclude = new Set(excludeIds)
  exclude.add(exerciseId)
  return relatedExercises(exerciseId, all, equipment, limit + exclude.size)
    .filter((e) => !exclude.has(e.id))
    .slice(0, limit)
}
