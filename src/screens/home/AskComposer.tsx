import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation } from 'wouter'
import { ArrowUp, BookmarkPlus, Check, Mic, Pencil, Play, Sparkles, Timer, X } from 'lucide-react'
import type { PendingAction } from '@/lib/agent'
import { useAssistantStore } from '@/lib/agent/chatStore'
import { toSpokenText } from '@/lib/agent/speech'
import { cancelSpeech, isTTSSupported, speak, useHoldToTalk } from '@/lib/voice'
import { useApp } from '@/store/app'
import { persona, resolveTone } from '@/lib/persona'
import { Button, toast } from '@/ui'
import { openAssistant, useAssistantUi } from '../assistant'
import { ASK_CHIPS, askForWorkout, loadAgent, refineRequest, savePreview, startPreview, type WorkoutPreview } from './askLogic'

type Phase =
  | { k: 'idle' }
  | { k: 'busy'; text: string }
  | { k: 'preview'; preview: WorkoutPreview; refining: boolean; savedId: string | null }
  | { k: 'reply'; text: string; pending: PendingAction[] }

/** "Potencia para boxeo · 45 min" → "Potencia para boxeo" (the minutes are shown next to it). */
const displayName = (name: string) => name.replace(/\s*·\s*\d+\s*min$/, '') || name

/** Live media-query match (short / narrow phones get the compact composer). */
function useMedia(query: string): boolean {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches
  const [on, setOn] = useState(get)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(query)
    const f = () => setOn(mq.matches)
    f()
    mq.addEventListener?.('change', f)
    return () => mq.removeEventListener?.('change', f)
  }, [query])
  return on
}

/** Warms the agent chunk on intent (focus / press), so the first answer does not wait for the download. */
const warm = () => void loadAgent().catch(() => {})

let seq = 0
/** Keeps what was asked on Home in the assistant's conversation, so "Abrir asistente" continues it. */
function remember(user: string, reply: string) {
  useAssistantStore.setState((s) => ({
    messages: [
      ...s.messages,
      { id: 2_000_000 + ++seq, role: 'user' as const, text: user, at: Date.now() },
      ...(reply ? [{ id: 2_000_000 + ++seq, role: 'assistant' as const, text: reply, at: Date.now(), source: 'local' as const }] : []),
    ].slice(-60),
  }))
}

/** Home hero: "¿Qué entrenamos hoy?" — hold to talk or type, get a workout preview, start it. */
export function AskComposer() {
  const [, navigate] = useLocation()
  const lang = useApp((s) => s.settings.speechLang)
  const haptics = useApp((s) => s.settings.vibration)
  const useAI = useAssistantUi((s) => s.useAI)
  const voiceReplies = useAssistantUi((s) => s.voiceReplies)
  const [phase, setPhase] = useState<Phase>({ k: 'idle' })
  const [text, setText] = useState('')
  const [partial, setPartial] = useState('')
  /** Screen-reader announcement (the plan arriving, an answer, an error). */
  const [announce, setAnnounce] = useState('')
  const short = useMedia('(max-height: 720px)')
  const narrow = useMedia('(max-width: 380px)')
  const inputRef = useRef<HTMLInputElement>(null)
  const ctrl = useRef<AbortController | null>(null)
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const rootRef = useRef<HTMLElement>(null)

  // bring the plan (and its "Empezar") into view once it is ready
  const phaseKind = phase.k
  useEffect(() => {
    if (phaseKind !== 'preview' && phaseKind !== 'reply') return
    const el = rootRef.current
    if (!el || typeof el.scrollIntoView !== 'function') return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    requestAnimationFrame(() => el.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' }))
  }, [phaseKind])

  useEffect(() => () => ctrl.current?.abort(), [])

  const say = useCallback(
    (reply: string) => {
      if (!voiceReplies || !isTTSSupported()) return
      const spoken = toSpokenText(reply)
      if (spoken) void speak(spoken, { lang })
    },
    [voiceReplies, lang],
  )

  const ask = useCallback(
    async (raw: string, source: 'voice' | 'text' = 'text') => {
      const t = raw.trim()
      if (!t || phaseRef.current.k === 'busy') return
      cancelSpeech()
      const cur = phaseRef.current
      const request = cur.k === 'preview' && cur.refining ? refineRequest(cur.preview.request, t) : t
      setText('')
      setPhase({ k: 'busy', text: t })
      ctrl.current?.abort()
      const c = new AbortController()
      ctrl.current = c
      const out = await askForWorkout(request, { navigate, source, noAI: !useAI, signal: c.signal })
      if (c.signal.aborted) return
      ctrl.current = null
      if (out.kind === 'preview') {
        setPhase({ k: 'preview', preview: out.preview, refining: false, savedId: null })
        setAnnounce(`Listo: ${displayName(out.preview.name)}, ${out.preview.minutes} minutos, ${out.preview.items.length} ejercicios. Botón Empezar disponible.`)
        remember(t, `Propuesta: «${out.preview.name}», ${out.preview.items.length} ejercicios.`)
        if (source === 'voice') {
          const tone = resolveTone(useApp.getState().settings.coachTone)
          say(
            tone === 'neutral'
              ? `Listo: ${displayName(out.preview.name)}, ${out.preview.minutes} minutos. ¿Empezamos?`
              : `${persona.line('plan_built', { routine: displayName(out.preview.name), exercises: out.preview.items.length, minutes: out.preview.minutes }, tone).spoken} ¿Empezamos?`,
          )
        }
        return
      }
      if (!out.text) return setPhase({ k: 'idle' })
      remember(t, out.text)
      setAnnounce(out.text)
      if (out.navigated) return setPhase({ k: 'idle' })
      setPhase({ k: 'reply', text: out.text, pending: out.pending })
      if (source === 'voice') say(out.text)
    },
    [navigate, useAI, say],
  )

  const hold = useHoldToTalk({
    lang,
    haptics,
    onPartial: setPartial,
    onResult: (t) => {
      setPartial('')
      void ask(t, 'voice')
    },
  })
  const listening = hold.listening || hold.processing
  useEffect(() => {
    if (!listening) setPartial('')
  }, [listening])

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void ask(text, 'text')
  }

  /** Back to idle; focus returns to the input (the button that was pressed is gone). */
  const reset = () => {
    ctrl.current?.abort()
    ctrl.current = null
    cancelSpeech()
    setPhase({ k: 'idle' })
    setAnnounce('')
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
  }

  const starting = useRef(false)
  const begin = async (p: WorkoutPreview, savedId: string | null) => {
    if (starting.current) return
    starting.current = true
    try {
      const out = await startPreview(p, navigate, savedId)
      if (!out.ok) toast.error(out.summary || 'No pude empezar ese entreno.')
    } catch {
      toast.error('No pude empezar ese entreno.')
    } finally {
      starting.current = false
    }
  }

  const save = async (p: WorkoutPreview) => {
    const r = await savePreview(p).catch(() => ({ ok: false, routineId: null, summary: '' }))
    if (!r.ok) return toast.error(r.summary || 'No pude guardarla.')
    setPhase({ k: 'preview', preview: p, refining: false, savedId: r.routineId })
    toast.success('Guardada en Rutinas')
  }

  const refine = () => {
    if (phase.k !== 'preview') return
    setPhase({ ...phase, refining: true })
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const answer = async (p: PendingAction, yes: boolean) => {
    const agent = await loadAgent().catch(() => null)
    if (!agent) return toast.error('No pude cargar el asistente.')
    if (yes) {
      const out = agent.confirmPending(p.id, { navigate, origin: 'model', confirmed: true })
      remember('Sí', out.summary)
      setPhase(out.ok ? { k: 'idle' } : { k: 'reply', text: out.summary, pending: [] })
      setAnnounce(out.summary)
      if (out.ok) requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
    } else {
      agent.cancelPending(p.id)
      reset()
    }
  }

  const refining = phase.k === 'preview' && phase.refining
  const busy = phase.k === 'busy'
  const placeholder = refining ? (narrow ? 'Ej.: sin barra, 20 min' : '¿Qué cambio? Ej.: sin barra, 20 min') : narrow ? 'Ej.: boxeo, 45 min' : 'Ej.: potencia de boxeo, 45 min'
  const compact = phase.k !== 'idle'
  // short phones: the idle composer is compact too (small mic in the input row, two chips) so "Hoy toca" stays in view
  const slim = compact || short
  const chips = short ? ASK_CHIPS.slice(0, 2) : ASK_CHIPS
  const micLabel = hold.listening && hold.mode === 'toggle' ? 'Toca para enviar' : 'Mantén pulsado y dime qué entrenar'

  return (
    <section
      ref={rootRef}
      className={`home-ask glass ${listening ? 'is-listening' : ''} ${busy ? 'is-busy' : ''} ${compact ? 'is-compact' : ''} ${short && !compact ? 'is-short' : ''}`}
      aria-label="¿Qué entrenamos hoy?"
      onFocusCapture={warm}
      onPointerDownCapture={warm}
    >
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
      <div className="home-ask__glow" aria-hidden="true" />
      <div className="home-ask__head">
        {!slim && (
          <span className="home-ask__eyebrow">
            <Sparkles size={14} aria-hidden="true" />
            Entreno con IA
          </span>
        )}
        <h2 className="home-ask__title">¿Qué entrenamos hoy?</h2>
        {(!slim || listening) && (
          <p className="home-ask__sub" aria-live="polite">
            {listening
              ? partial || (hold.processing ? 'Procesando…' : 'Te escucho…')
              : hold.supported
                ? 'Dímelo o escríbelo y te lo dejo listo para empezar.'
                : 'Escríbelo y te lo dejo listo para empezar.'}
          </p>
        )}
      </div>

      {hold.supported && !slim && (
        <div className="home-ask__micwrap">
          <MicOrb hold={hold} label={micLabel} disabled={busy} />
          <span className="home-ask__hint">
            {listening ? (hold.mode === 'hold' ? 'Suelta para enviar · desliza para cancelar' : 'Toca el micrófono para enviar') : 'Mantén pulsado para hablar'}
          </span>
        </div>
      )}
      {hold.error && !listening && (
        <p className="home-ask__error" role="alert">
          {hold.error}
        </p>
      )}

      <form className="home-ask__form" onSubmit={onSubmit}>
        {hold.supported && slim && <MicOrb hold={hold} label={micLabel} disabled={busy} small />}
        <input
          ref={inputRef}
          className="home-ask__input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          aria-label={refining ? 'Qué quieres cambiar' : 'Qué quieres entrenar'}
          enterKeyHint="go"
          autoComplete="off"
          autoCapitalize="sentences"
          disabled={busy}
        />
        <button type="submit" className="home-ask__send" aria-label={refining ? 'Aplicar cambio' : 'Armar entreno'} disabled={!text.trim() || busy}>
          <ArrowUp size={20} strokeWidth={2.6} aria-hidden="true" />
        </button>
      </form>

      {phase.k === 'idle' && (
        <div className="home-ask__chips" role="group" aria-label="Ideas rápidas">
          {chips.map((c) => (
            <button key={c.id} type="button" className="home-ask__chip" onClick={() => void ask(c.text, 'text')}>
              {c.label}
            </button>
          ))}
        </div>
      )}

      {phase.k === 'busy' && (
        <div className="home-plan home-plan--loading" role="status" aria-label="Armando tu entreno">
          <div className="home-plan__asked">«{phase.text}»</div>
          <div className="home-plan__shimmer" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <span className="home-plan__status">Armando tu entreno…</span>
          <Button variant="ghost" size="sm" onClick={reset}>
            Cancelar
          </Button>
        </div>
      )}

      {phase.k === 'preview' && <PlanPreview phase={phase} onStart={(p, id) => void begin(p, id)} onSave={(p) => void save(p)} onRefine={refine} onClose={reset} />}

      {phase.k === 'reply' && (
        <div className="home-reply" role="status">
          <button type="button" className="home-plan__close home-reply__close" aria-label="Cerrar respuesta" onClick={reset}>
            <X size={18} />
          </button>
          <p className="home-reply__text">{phase.text}</p>
          {phase.pending.map((p) => (
            <div key={p.id} className="home-reply__row">
              <Button variant="ghost" size="sm" onClick={() => void answer(p, false)}>
                Cancelar
              </Button>
              <Button variant="primary" size="sm" onClick={() => void answer(p, true)}>
                Confirmar
              </Button>
            </div>
          ))}
          <div className="home-reply__row home-reply__row--start">
            <Button variant="glass" size="sm" icon={<Sparkles size={16} />} onClick={() => openAssistant()}>
              Seguir en el asistente
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

function MicOrb({ hold, label, disabled, small }: { hold: ReturnType<typeof useHoldToTalk>; label: string; disabled: boolean; small?: boolean }) {
  return (
    <button
      type="button"
      className={`home-mic ${small ? 'home-mic--sm' : ''} ${hold.listening ? 'is-on' : ''} ${hold.processing ? 'is-busy' : ''}`}
      aria-label={label}
      disabled={disabled}
      {...hold.bind}
      style={{ ...hold.bind.style, ...(hold.cancelProgress > 0 ? { opacity: 1 - hold.cancelProgress * 0.45 } : null) }}
    >
      <span className="home-mic__ring" aria-hidden="true" />
      <span className="home-mic__ring home-mic__ring--2" aria-hidden="true" />
      <Mic size={small ? 20 : 32} strokeWidth={2.2} aria-hidden="true" />
    </button>
  )
}

function PlanPreview({
  phase,
  onStart,
  onSave,
  onRefine,
  onClose,
}: {
  phase: Extract<Phase, { k: 'preview' }>
  onStart: (p: WorkoutPreview, savedId: string | null) => void
  onSave: (p: WorkoutPreview) => void
  onRefine: () => void
  onClose: () => void
}) {
  const { preview: p, savedId, refining } = phase
  const shown = p.items.slice(0, 8)
  return (
    <div className="home-plan" role="region" aria-label="Entreno propuesto">
      <div className="home-plan__top">
        <div className="grow">
          <span className="home-plan__badge">
            <Sparkles size={12} aria-hidden="true" />
            {p.via === 'ai' ? 'Armado con IA' : 'Armado para ti'}
          </span>
          <h3 className="home-plan__name">{displayName(p.name)}</h3>
          <div className="home-plan__meta">
            <span>
              <Timer size={14} aria-hidden="true" /> ~{p.minutes} min
            </span>
            <span>{p.items.length} ejercicios</span>
            {p.focus && <span className="truncate">{p.focus}</span>}
          </div>
        </div>
        <button type="button" className="home-plan__close" aria-label="Descartar propuesta" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      {p.rationale && <p className="home-plan__why">{p.rationale}</p>}
      <ol className="home-plan__list" aria-label="Ejercicios">
        {shown.map((it, i) => (
          <li key={`${it.exerciseId}-${i}`} className="home-plan__item" style={{ '--i': i } as React.CSSProperties}>
            <span className="home-plan__idx num" aria-hidden="true">
              {i + 1}
            </span>
            <span className="home-plan__ex">{it.name}</span>
            <span className="home-plan__dose num">{it.dose}</span>
          </li>
        ))}
      </ol>
      {p.notes.length > 0 && <p className="home-plan__notes">{p.notes.slice(0, 2).join(' ')}</p>}
      {refining && <p className="home-plan__refine">Dime o escribe qué cambio: «sin barra», «20 minutos», «más core»…</p>}
      <div className="home-plan__go">
        <Button variant="primary" size="xl" block icon={<Play size={22} fill="currentColor" />} onClick={() => onStart(p, savedId)}>
          Empezar
        </Button>
      </div>
      <div className="home-plan__actions">
        <Button variant="glass" size="md" block icon={<Pencil size={16} />} onClick={onRefine} aria-pressed={refining}>
          Cambiar algo
        </Button>
        {savedId ? (
          <span className="home-plan__saved" role="status">
            <Check size={16} aria-hidden="true" /> En Rutinas
          </span>
        ) : (
          <Button variant="glass" size="md" block icon={<BookmarkPlus size={16} />} aria-label="Guardar como rutina" onClick={() => onSave(p)}>
            Guardar
          </Button>
        )}
      </div>
    </div>
  )
}
