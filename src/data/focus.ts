/**
 * Fine-grained training focus ("enfoque") of every built-in exercise — drives "Similares"
 * (related exercises that keep the same routine structure on a day you want to swap one).
 *
 * The movement PATTERN (defs.ts) is coarse on purpose (flat, incline and decline presses are all
 * 'horizontal_push'); the FOCUS answers "what does this slot of my routine train?". Grouping rules:
 * - Chest presses split by bench angle: flat · incline (upper chest) · decline (lower chest).
 *   Feet-elevated push-ups ('decline-push-up') press at an upward angle → incline focus; hands-elevated
 *   push-ups ('incline-push-up') press at a downward angle → decline focus. Knee push-ups and the
 *   floor press are flat. Flyes (dumbbell, cable, pec deck) are their own focus.
 * - Back: vertical pulls (pull-ups, chin-ups, pulldowns) never mix with horizontal rows; straight-arm
 *   lat work (pullover) and lower-back extensions are separate.
 * - Shoulders: overhead pressing ≠ lateral raises ≠ front raises ≠ rear delts (face pull, reverse fly).
 * - Biceps: regular curls (any grip implement) vs hammer (neutral grip, brachialis/brachioradialis).
 * - Triceps: arm-at-side extensions (pushdown, kickback, band) · overhead / lying extensions (long
 *   head under stretch: overhead, skull crusher) · compound pressing (close grip, diamond, dips).
 * - Legs: bilateral knee-dominant squats (incl. hack, Smith, leg press, wall sit) · unilateral
 *   split squats / lunges / step-ups · knee extension · hip hinge (deadlift, RDL, swing) · knee
 *   flexion (leg curls, nordic) · hip thrust / bridges · glute kickback · hip abduction.
 * - Calves: straight-knee (gastrocnemius) vs seated bent-knee (soleus).
 * - Core: anti-extension (plank, rollout, dead bug) · anti-rotation / lateral (Pallof, side plank,
 *   bird dog) · spinal flexion (crunches) · leg raises (hip flexion) · rotation.
 * - Grip, machine cardio, bodyweight conditioning and full body each form one focus.
 * - Athletic power: plyometric jumps (box / broad jump) · upper-body punch power (med-ball chest pass,
 *   plyo push-up, landmine punch) · rotational power (med-ball throws, landmine rotation, woodchop) ·
 *   boxing rounds (shadow, heavy bag). Push press stays with overhead pressing; jump rope is conditioning.
 */

export type ExerciseFocus =
  | 'chest_press_flat'
  | 'chest_press_incline'
  | 'chest_press_decline'
  | 'chest_fly'
  | 'vertical_pull'
  | 'horizontal_row'
  | 'lat_straight_arm'
  | 'lower_back'
  | 'overhead_press'
  | 'lateral_raise'
  | 'front_raise'
  | 'rear_delt'
  | 'biceps_curl'
  | 'hammer_curl'
  | 'triceps_extension'
  | 'triceps_overhead'
  | 'triceps_press'
  | 'grip'
  | 'squat'
  | 'split_squat'
  | 'knee_extension'
  | 'hip_hinge'
  | 'knee_flexion'
  | 'hip_thrust'
  | 'glute_kickback'
  | 'hip_abduction'
  | 'calf_straight'
  | 'calf_seated'
  | 'core_anti_extension'
  | 'core_anti_rotation'
  | 'core_crunch'
  | 'core_leg_raise'
  | 'core_rotation'
  | 'cardio_machine'
  | 'conditioning'
  | 'full_body'
  | 'power_lower'
  | 'power_upper'
  | 'power_rotational'
  | 'combat_rounds'

export const FOCUS_LABEL: Record<ExerciseFocus, string> = {
  chest_press_flat: 'Press plano',
  chest_press_incline: 'Press inclinado',
  chest_press_decline: 'Press declinado',
  chest_fly: 'Aperturas',
  vertical_pull: 'Jalón vertical',
  horizontal_row: 'Remo horizontal',
  lat_straight_arm: 'Dorsal con brazos rectos',
  lower_back: 'Zona lumbar',
  overhead_press: 'Press de hombro',
  lateral_raise: 'Elevación lateral',
  front_raise: 'Elevación frontal',
  rear_delt: 'Deltoide posterior',
  biceps_curl: 'Curl de bíceps',
  hammer_curl: 'Martillo',
  triceps_extension: 'Extensión de tríceps',
  triceps_overhead: 'Tríceps sobre la cabeza',
  triceps_press: 'Press y fondos de tríceps',
  grip: 'Agarre',
  squat: 'Sentadilla',
  split_squat: 'Zancada / unilateral',
  knee_extension: 'Extensión de rodilla',
  hip_hinge: 'Bisagra (peso muerto)',
  knee_flexion: 'Curl femoral',
  hip_thrust: 'Empuje de cadera',
  glute_kickback: 'Patada de glúteo',
  hip_abduction: 'Abducción de cadera',
  calf_straight: 'Gemelos',
  calf_seated: 'Sóleo (sentado)',
  core_anti_extension: 'Core anti-extensión',
  core_anti_rotation: 'Core anti-rotación',
  core_crunch: 'Crunch abdominal',
  core_leg_raise: 'Elevación de piernas',
  core_rotation: 'Rotación de tronco',
  cardio_machine: 'Cardio en máquina',
  conditioning: 'Acondicionamiento',
  full_body: 'Cuerpo completo',
  power_lower: 'Potencia de piernas',
  power_upper: 'Potencia de tren superior',
  power_rotational: 'Potencia rotacional',
  combat_rounds: 'Rounds de boxeo',
}

const GROUPS: Record<ExerciseFocus, readonly string[]> = {
  chest_press_flat: ['bench-press', 'dumbbell-bench-press', 'machine-chest-press', 'dumbbell-floor-press', 'push-up', 'knee-push-up'],
  chest_press_incline: ['incline-bench-press', 'incline-dumbbell-press', 'incline-machine-press', 'smith-incline-press', 'decline-push-up'],
  chest_press_decline: ['decline-bench-press', 'incline-push-up'],
  chest_fly: ['dumbbell-fly', 'cable-crossover', 'pec-deck'],
  vertical_pull: ['pull-up', 'chin-up', 'band-assisted-pull-up', 'assisted-pull-up-machine', 'lat-pulldown'],
  horizontal_row: ['barbell-row', 'dumbbell-row', 'seated-cable-row', 'machine-row', 'inverted-row', 'band-row'],
  lat_straight_arm: ['dumbbell-pullover', 'straight-arm-pulldown'],
  lower_back: ['back-extension', 'superman'],
  overhead_press: ['overhead-press', 'dumbbell-shoulder-press', 'arnold-press', 'machine-shoulder-press', 'pike-push-up', 'push-press'],
  lateral_raise: ['lateral-raise', 'cable-lateral-raise', 'band-lateral-raise'],
  front_raise: ['front-raise'],
  rear_delt: ['rear-delt-fly', 'reverse-pec-deck', 'face-pull', 'band-pull-apart', 'prone-ytw'],
  biceps_curl: ['barbell-curl', 'ez-bar-curl', 'dumbbell-curl', 'preacher-curl', 'cable-curl', 'incline-dumbbell-curl', 'band-curl'],
  hammer_curl: ['hammer-curl'],
  triceps_extension: ['triceps-pushdown', 'triceps-kickback', 'band-triceps-extension'],
  triceps_overhead: ['overhead-triceps-extension', 'cable-overhead-triceps-extension', 'skull-crusher'],
  triceps_press: ['close-grip-bench-press', 'diamond-push-up', 'dips', 'bench-dips'],
  grip: ['farmer-walk', 'dead-hang'],
  squat: ['back-squat', 'front-squat', 'goblet-squat', 'hack-squat', 'smith-squat', 'leg-press', 'bodyweight-squat', 'jump-squat', 'wall-sit'],
  split_squat: ['bulgarian-split-squat', 'bodyweight-bulgarian-split-squat', 'dumbbell-lunge', 'bodyweight-lunge', 'step-up'],
  knee_extension: ['leg-extension'],
  hip_hinge: ['deadlift', 'romanian-deadlift', 'dumbbell-romanian-deadlift', 'single-leg-rdl', 'kettlebell-swing'],
  knee_flexion: ['lying-leg-curl', 'seated-leg-curl', 'nordic-curl', 'sliding-leg-curl'],
  hip_thrust: ['hip-thrust', 'dumbbell-hip-thrust', 'glute-bridge', 'single-leg-glute-bridge'],
  glute_kickback: ['cable-glute-kickback'],
  hip_abduction: ['hip-abduction-machine', 'band-lateral-walk'],
  calf_straight: ['standing-calf-raise', 'dumbbell-calf-raise', 'bodyweight-calf-raise'],
  calf_seated: ['seated-calf-raise'],
  core_anti_extension: ['plank', 'ab-wheel-rollout', 'dead-bug'],
  core_anti_rotation: ['pallof-press', 'band-pallof-press', 'side-plank', 'bird-dog'],
  core_crunch: ['crunch', 'cable-crunch'],
  core_leg_raise: ['lying-leg-raise', 'hanging-leg-raise'],
  core_rotation: ['russian-twist', 'bicycle-crunch'],
  cardio_machine: ['stationary-bike', 'treadmill', 'elliptical', 'rowing-machine'],
  conditioning: ['jumping-jack', 'high-knees', 'mountain-climber', 'jump-rope'],
  full_body: ['burpee', 'dumbbell-thruster', 'medicine-ball-slam'],
  // explosive / athletic work (power, combat sports): plyometric jumps · upper-body "punch" power · rotational power
  power_lower: ['box-jump', 'broad-jump'],
  power_upper: ['medicine-ball-chest-pass', 'plyometric-push-up', 'landmine-punch-press'],
  power_rotational: ['medicine-ball-rotational-throw', 'landmine-rotation', 'cable-woodchop'],
  combat_rounds: ['shadow-boxing', 'heavy-bag-rounds'],
}

/** Focus of every built-in exercise id (custom exercises have none). */
export const FOCUS_OF: Record<string, ExerciseFocus> = Object.fromEntries(
  (Object.entries(GROUPS) as [ExerciseFocus, readonly string[]][]).flatMap(([focus, ids]) => ids.map((id) => [id, focus])),
)

export function focusOf(id: string): ExerciseFocus | undefined {
  return Object.prototype.hasOwnProperty.call(FOCUS_OF, id) ? FOCUS_OF[id] : undefined
}

/** Short Spanish label of an exercise's focus ('Press plano'), or undefined for custom exercises. */
export function focusLabelOf(id: string): string | undefined {
  const f = focusOf(id)
  return f ? FOCUS_LABEL[f] : undefined
}
