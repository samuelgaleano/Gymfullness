/**
 * Home "¿Qué entrenamos hoy?": turns a spoken/typed request into a workout PREVIEW (nothing starts until the user taps
 * "Empezar"). Ordinary requests are composed locally (instant, offline); tailored ones go through the agent, whose
 * build_workout call is turned into a preview (start=false) on the fly. Anything that is not a workout request gets
 * the agent's normal answer (and may act, e.g. "empieza mi rutina" starts it).
 */
import type { AgentResult, PendingAction, ToolOutcome } from '@/lib/agent'
import { getExercise } from '@/store/app'

/**
 * The agent (tools, local router, composer, voice parser) is a separate chunk loaded on demand, so Home paints without
 * it; the composer warms it on intent (focus / press) and App prefetches it on idle.
 */
type AgentModule = typeof import('@/lib/agent')
let agentP: Promise<AgentModule> | null = null
export const loadAgent = (): Promise<AgentModule> => {
  if (!agentP) agentP = import('@/lib/agent').catch((e: unknown) => {
    agentP = null
    throw e
  })
  return agentP
}
import type { SetSource } from '@/lib/types'

export interface PreviewItem {
  exerciseId: string
  name: string
  /** "4 × 8–10", "3 × 40 s". */
  dose: string
  restSec: number
}

export interface WorkoutPreview {
  /** build_workout args that reproduce this exact plan (start/save are set by the caller). */
  args: Record<string, unknown>
  request: string
  name: string
  focus: string
  minutes: number
  rationale: string
  notes: string[]
  items: PreviewItem[]
  /** 'local' = composed on the device; 'ai' = exercises chosen by the model. */
  via: 'local' | 'ai'
}

export type AskOutcome =
  | { kind: 'preview'; preview: WorkoutPreview }
  | { kind: 'reply'; text: string; pending: PendingAction[]; navigated: boolean; result: AgentResult | null }

const NAV_TOOLS = new Set(['navigate', 'start_workout', 'finish_workout', 'build_workout'])

export function doseLabel(it: { sets: number; repsMin: number; repsMax: number; targetSeconds?: number }): string {
  if (it.targetSeconds) return `${it.sets} × ${it.targetSeconds >= 120 && it.targetSeconds % 60 === 0 ? `${it.targetSeconds / 60} min` : `${it.targetSeconds} s`}`
  return `${it.sets} × ${it.repsMin === it.repsMax ? it.repsMin : `${it.repsMin}–${it.repsMax}`}`
}

/** Computes the preview for build_workout args without touching the store. */
export async function previewFromArgs(args: Record<string, unknown>, via: WorkoutPreview['via']): Promise<WorkoutPreview | { error: string }> {
  return previewWith(await loadAgent(), args, via)
}

function previewWith(agent: AgentModule, args: Record<string, unknown>, via: WorkoutPreview['via']): WorkoutPreview | { error: string } {
  const { start: _s, save: _v, ...clean } = args
  const built = agent.buildWorkoutPlan(clean)
  if ('ok' in built) return { error: (built as ToolOutcome).summary || 'No pude armar ese entreno.' }
  return {
    args: clean,
    request: typeof clean.request === 'string' ? clean.request : '',
    name: built.name,
    focus: built.focus,
    minutes: built.minutes,
    rationale: built.rationale,
    notes: built.notes,
    via,
    items: built.items.map((it) => ({
      exerciseId: it.exerciseId,
      name: getExercise(it.exerciseId)?.name ?? it.exerciseId,
      dose: doseLabel(it),
      restSec: it.restSec,
    })),
  }
}

/** "potencia de boxeo" + "más corto" → one request the composer (or the model) reads as a whole. */
const DURATION_SRC = String.raw`\s*\b(?:de|en)?\s*(?:\d+(?:[.,]\d+)?|media|una|un)\s*(?:minutos?|mins?|horas?|h)\b`
const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export function refineRequest(previous: string, change: string): string {
  const b = change.trim()
  let a = previous.trim()
  // a new length replaces the old one ("pierna de 45 minutos" + "20 minutos", "más corto")
  if (new RegExp(DURATION_SRC, 'i').test(b) || /\bmas (corto|largo)\b/.test(fold(b))) a = a.replace(new RegExp(DURATION_SRC, 'gi'), '')
  a = a.replace(/[.\s]+$/, '')
  if (!a) return b
  if (!b) return a
  return `${a}. Cambio: ${b}`.slice(0, 300)
}

export interface AskOptions {
  navigate?: (route: string) => void
  source?: SetSource
  noAI?: boolean
  signal?: AbortSignal
  history?: { role: 'user' | 'assistant'; text: string }[]
}

/** Request → preview (local first, then the agent), or the agent's answer for anything else. Never throws. */
export async function askForWorkout(text: string, opts: AskOptions = {}): Promise<AskOutcome> {
  const t = text.trim()
  if (!t) return { kind: 'reply', text: 'Dime qué quieres entrenar.', pending: [], navigated: false, result: null }

  let agent: AgentModule
  try {
    agent = await loadAgent()
  } catch {
    return { kind: 'reply', text: 'No pude cargar el asistente. Revisa tu conexión y prueba de nuevo.', pending: [], navigated: false, result: null }
  }
  const local = agent.localWorkoutCall(t)
  if (local) {
    const p = previewWith(agent, local.args, 'local')
    if (!('error' in p)) return { kind: 'preview', preview: p }
  }

  // the agent may call build_workout (AI-picked exercises, or the offline composer): make it a preview, not a start
  let captured = null as Record<string, unknown> | null
  let result: AgentResult | null = null
  try {
    result = await agent.runAgent({
      text: t,
      history: opts.history,
      ctx: { route: '/' },
      navigate: opts.navigate,
      source: opts.source,
      noAI: opts.noAI,
      signal: opts.signal,
      onEvent: (e) => {
        if (e.type === 'tool_start' && e.name === 'build_workout' && !captured) {
          // same object the tool is about to run with (emitted right before execution)
          e.args.start = false
          delete e.args.save
          captured = { ...e.args }
        }
      },
    })
  } catch {
    result = null
  }
  if (!result) return { kind: 'reply', text: 'Algo salió mal. Prueba de nuevo.', pending: [], navigated: false, result: null }
  if (result.source === 'aborted') return { kind: 'reply', text: '', pending: [], navigated: false, result }

  // "Cambiar algo" with a change the composer cannot apply, and no AI to apply it: say so (never the same plan again)
  const change = agent.unappliedChange(t)
  if (change && !result.usedAI) {
    return {
      kind: 'reply',
      text: `No supe aplicar «${change.slice(0, 60)}» sin la IA. Prueba con «sin barra», «20 minutos», «más core» o «menos ejercicios».`,
      pending: [],
      navigated: false,
      result,
    }
  }
  const builtOk = result.tools.some((x) => x.name === 'build_workout' && x.ok)
  if (captured && builtOk) {
    const rows = captured.exercises
    const p = previewWith(agent, captured, Array.isArray(rows) && rows.length > 0 ? 'ai' : 'local')
    if (!('error' in p)) return { kind: 'preview', preview: p }
  }
  // the AI could not answer (off, offline, limit, error): on this screen a request is about training, so compose it here
  const question = /[¿?]/.test(t) || /^(como|que|cual|cuanto|cuantos|cuantas|por que|donde|cuando)\b/.test(fold(t))
  if (!question && !result.usedAI && (result.source === 'fallback' || result.source === 'limit') && !result.tools.length) {
    const p = previewWith(agent, { request: t }, 'local')
    if (!('error' in p)) return { kind: 'preview', preview: p }
  }
  const navigated = result.tools.some((x) => x.ok && NAV_TOOLS.has(x.name) && x.name !== 'build_workout')
  return { kind: 'reply', text: result.text, pending: result.pending, navigated, result }
}

/** "Empezar": starts exactly the previewed plan (or the saved routine). */
export async function startPreview(p: WorkoutPreview, navigate: (route: string) => void, routineId?: string | null): Promise<ToolOutcome> {
  const { executeTool } = await loadAgent()
  if (routineId) return executeTool({ id: `home-start-${Date.now()}`, name: 'start_workout', args: { routine_id: routineId } }, { origin: 'local', navigate })
  return executeTool({ id: `home-build-${Date.now()}`, name: 'build_workout', args: { ...p.args, start: true } }, { origin: 'local', navigate })
}

/** "Guardar como rutina": stores the plan in Routines without starting it. Returns the new routine id. */
export async function savePreview(p: WorkoutPreview): Promise<{ ok: boolean; routineId: string | null; summary: string }> {
  const { executeTool } = await loadAgent()
  const out = executeTool({ id: `home-save-${Date.now()}`, name: 'build_workout', args: { ...p.args, start: false, save: true } }, { origin: 'local' })
  const id = out.ok && out.result && typeof out.result === 'object' ? ((out.result as { routine_id?: string }).routine_id ?? null) : null
  return { ok: out.ok && !!id, routineId: id, summary: out.summary }
}

/** Suggestion chips of the Home composer (the first one may be the plan's next routine). */
export const ASK_CHIPS: { id: string; label: string; text: string }[] = [
  { id: 'boxing', label: 'Potencia de boxeo', text: 'entrenamiento enfocado a potencia de boxeo' },
  { id: 'legs30', label: 'Pierna en 30 min', text: 'pierna rápida de 30 minutos' },
  { id: 'home', label: 'Full body en casa', text: 'full body en casa sin equipo' },
]
