/** Pure helpers of the assistant UI (no React). */
import type { ChatMessage, Suggestion } from '@/lib/agent'

const strip = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const YES = new Set(['si', 'sip', 'claro', 'dale', 'ok', 'okey', 'vale', 'confirmo', 'confirmar', 'confirma', 'adelante', 'hazlo', 'de acuerdo', 'si hazlo', 'si dale', 'si claro', 'si confirmo', 'si por favor', 'por favor', 'correcto', 'afirmativo'])
const NO = new Set(['no', 'nop', 'nel', 'cancela', 'cancelar', 'cancelalo', 'mejor no', 'no gracias', 'no lo hagas', 'negativo', 'olvidalo', 'para', 'detente', 'no no'])

/** A spoken/typed yes or no only answers a question asked this recently; older cards need a tap. */
export const ANSWER_WINDOW_MS = 90_000

/** "sí" / "dale" / "confirmo" answers to a pending confirmation. */
export const isYes = (text: string): boolean => YES.has(strip(text))
/** "no" / "cancela" answers to a pending confirmation. */
export const isNo = (text: string): boolean => NO.has(strip(text))

/** Conversation is per day: a conversation whose last message is from another day is stale. */
export function isStaleConversation(messages: Pick<ChatMessage, 'at'>[], now = Date.now()): boolean {
  if (!messages.length) return false
  const a = new Date(messages[messages.length - 1].at)
  const b = new Date(now)
  return a.getFullYear() !== b.getFullYear() || a.getMonth() !== b.getMonth() || a.getDate() !== b.getDate()
}

export type AiMode = 'ai' | 'basic'

/** Badge state: "basic" when only the local router can answer. */
export function aiMode(p: { useAI: boolean; available: boolean | null; online: boolean; remaining: number }): { mode: AiMode; reason: string } {
  if (!p.useAI) return { mode: 'basic', reason: 'IA apagada en Ajustes' }
  if (!p.online) return { mode: 'basic', reason: 'Sin conexión' }
  if (p.available === false) return { mode: 'basic', reason: 'IA no disponible' }
  if (p.remaining <= 0) return { mode: 'basic', reason: 'Límite diario de IA' }
  return { mode: 'ai', reason: '' }
}

export const capLabel = (u: { used: number; cap: number; remaining: number }): string =>
  u.remaining <= 0 ? `Llegaste al límite de hoy (${u.cap} consultas con IA). Mañana vuelven.` : `${u.used}/${u.cap} consultas con IA hoy`

/** Tool chips worth showing under a message (drops ones that only repeat the message text). */
export function visibleTools(m: Pick<ChatMessage, 'text' | 'tools'>): NonNullable<ChatMessage['tools']> {
  const text = m.text.trim()
  return (m.tools ?? []).filter((t) => t.summary && t.summary.trim() !== text && !t.summary.trim().startsWith('¿'))
}

export const formatRest = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`

/** Kept for older callers: examples during a workout. */
export const FIRST_HINTS = ['«Registra 8 con 70»', '«Cambia este ejercicio»', '«Ponme 2 minutos de descanso»'] as const

/**
 * Examples in the empty conversation: things the assistant DOES (tapping one fills the input, never acts by itself).
 * Without a workout the first job is building one; during a workout it is logging and adjusting.
 */
export function firstHints(active: boolean): string[] {
  return active
    ? ['Registra 8 con 70', 'Cambia este ejercicio', 'Ponme 2 minutos de descanso', '¿Cómo respiro en este ejercicio?']
    : ['Ármame un entreno de pierna de 30 min', 'Entreno de potencia de boxeo', 'Empieza mi rutina de hoy', '¿Cómo voy esta semana?']
}

const ORDER_IDLE = ['build-ask', 'build-quick', 'build-boxing', 'start', 'today', 'how', 'make', 'units', 'weight', 'progress']
const ORDER_ACTIVE = ['skip-rest', 'more-rest', 'same', 'log', 'swap', 'rest-2', 'finish', 'whats-next', 'next-ex', 'how', 'undo', 'progress']

/** Action-first chips: asking for a workout / logging and adjusting before coach-style questions. */
export function pickChips(all: Suggestion[], active: boolean, max = 5): Suggestion[] {
  const extra: Suggestion[] = active
    ? [
        { id: 'log', label: 'Registrar serie…', text: 'hice ', send: false },
        { id: 'rest-2', label: 'Descanso de 2 min', text: 'ponme 2 minutos de descanso', send: true },
      ]
    : [{ id: 'build-ask', label: 'Ármame un entreno…', text: 'ármame un entreno de ', send: false }]
  const order = active ? ORDER_ACTIVE : ORDER_IDLE
  const byId = new Map<string, Suggestion>()
  for (const x of [...all, ...extra]) if (!byId.has(x.id)) byId.set(x.id, x)
  // our own wording of the "ask for a workout" chip
  if (!active) byId.set('build-ask', extra[0])
  const resting = byId.has('skip-rest')
  const out: Suggestion[] = []
  for (const id of order) {
    const x = byId.get(id)
    if (!x) continue
    if (resting && (id === 'rest-2' || id === 'log')) continue
    out.push(x)
  }
  for (const x of byId.values()) if (!out.includes(x) && !(resting && (x.id === 'rest-2' || x.id === 'log'))) out.push(x)
  return out.slice(0, max)
}

/** The message is just the outcome of its actions: show it as chips only (no duplicate bubble). */
export function isChipOnly(m: Pick<ChatMessage, 'text' | 'tools'>): boolean {
  const t = m.text.trim()
  // a question ("¿Terminar el entreno?") is a pending confirmation, not a done action
  return !!m.tools?.length && !t.startsWith('¿') && m.tools.every((x) => x.summary.trim() === t)
}
