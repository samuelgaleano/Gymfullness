import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Keyboard, Mic, Pencil, Send, Sparkles, X } from 'lucide-react'
import { getCursorInfo } from '@/lib/workout/engine'
import { useApp } from '@/store/app'
import { IconButton } from '@/ui'
import { openAssistant } from '@/screens/assistant/assistantStore'
import { AUTO_CONFIRM_MS, type Voice } from './useVoice'
import './voice.css'

/**
 * Bottom bar: the one primary action + the ONE mic (sets, commands and questions), with the voice bubble floating
 * above and a slim hint row that also keeps the full assistant one tap away.
 */
export function WorkoutBottom({ voice, children }: { voice: Voice; children: ReactNode }) {
  const busy = voice.hold.listening || voice.hold.processing || !!voice.pending || !!voice.reply || voice.textOpen
  return (
    <div className="wk-bottom">
      <VoiceLayer voice={voice} />
      <div className={`wk-voicehint ${busy ? 'is-hidden' : ''}`} aria-hidden={busy || undefined}>
        <span className="wk-voicehint__text">
          <Mic size={13} aria-hidden="true" />
          {/* narrow phones get the short copy (CSS), so the example itself is never cut */}
          <span className="wk-voicehint__long">{voice.hold.supported ? 'Mantén y di «hice 8 con 70» o pregunta' : 'Escribe «8 con 70» o pregunta'}</span>
          <span className="wk-voicehint__short">{voice.hold.supported ? 'Mantén y di «8 con 70»' : 'Escribe «8 con 70»'}</span>
        </span>
        <button type="button" className="wk-voicehint__btn" aria-label="Abrir asistente" tabIndex={busy ? -1 : undefined} onClick={() => openAssistant()}>
          <Sparkles size={14} aria-hidden="true" />
          Asistente
        </button>
      </div>
      <div className="wk-bottom__row">
        <div className="wk-bottom__main">{children}</div>
        <MicButton voice={voice} />
      </div>
    </div>
  )
}

function MicButton({ voice }: { voice: Voice }) {
  const { hold, textOpen, setTextOpen } = voice
  if (!hold.supported) {
    return (
      <button
        type="button"
        className={`wk-mic ${textOpen ? 'wk-mic--on' : ''}`}
        aria-label="Escribir serie"
        aria-expanded={textOpen}
        onClick={() => setTextOpen(!textOpen)}
      >
        <Keyboard size={28} />
      </button>
    )
  }
  const busy = hold.listening || hold.processing
  return (
    <button
      type="button"
      className={`wk-mic ${hold.listening ? 'wk-mic--on' : ''} ${hold.processing ? 'wk-mic--busy' : ''}`}
      aria-label="Mantén pulsado para dictar la serie"
      {...hold.bind}
      style={{ ...hold.bind.style, ...(hold.cancelProgress > 0 ? { opacity: 1 - hold.cancelProgress * 0.4 } : null) }}
    >
      {busy && <span className="wk-mic__pulse" aria-hidden="true" />}
      <Mic size={28} />
    </button>
  )
}

/** "Serie 2" of the set a spoken entry would log (the cursor). */
function useSetNumber(): number {
  return useApp((s) => (s.activeSession ? getCursorInfo(s.activeSession).setNumber : 0))
}

function VoiceLayer({ voice }: { voice: Voice }) {
  const { hold, pending, textOpen, reply } = voice
  const live = hold.listening || hold.processing
  const setNo = useSetNumber()

  if (textOpen && !hold.supported) return <TextEntry voice={voice} />

  if (live) {
    return (
      <div className="wk-bubble glass" role="status" aria-live="polite">
        <span className="wk-bubble__dot" aria-hidden="true" />
        <div className="wk-bubble__body">
          <div className="wk-bubble__label">{hold.processing ? 'Procesando…' : 'Escuchando…'}</div>
          <div className="wk-bubble__text">
            {hold.transcript || (hold.listening ? 'Di «hice 8 con 70» o pregunta' : '')}
          </div>
          {hold.listening && hold.mode === 'hold' && (
            <div className="wk-bubble__hint">Suelta para enviar · desliza para cancelar</div>
          )}
        </div>
      </div>
    )
  }

  if (pending) {
    return (
      <div className="wk-confirm glass" role="status" aria-live="assertive">
        <div className="wk-confirm__row">
          <Check size={22} className="wk-confirm__check" aria-hidden="true" />
          <div className="wk-confirm__label num">
            {setNo > 0 && <span className="wk-confirm__set">Serie {setNo} · </span>}
            {pending.label}
          </div>
          <IconButton label="Editar valores" variant="glass" size="sm" onClick={voice.edit}>
            <Pencil size={16} />
          </IconButton>
          <IconButton label="Cancelar" variant="glass" size="sm" onClick={voice.cancel}>
            <X size={18} />
          </IconButton>
          {!pending.auto && (
            <button type="button" className="wk-confirm__ok" onClick={voice.confirm}>
              Confirmar
            </button>
          )}
        </div>
        {pending.auto ? (
          <span key={pending.id} className="wk-confirm__bar" style={{ animationDuration: `${AUTO_CONFIRM_MS}ms` }} aria-hidden="true" />
        ) : (
          <div className="wk-confirm__hint">No estoy seguro de haber entendido bien.</div>
        )}
      </div>
    )
  }

  if (reply) return <ReplyBubble voice={voice} />

  return null
}

/** The assistant's short answer to something that was not a set (asked by voice or text), without leaving the workout. */
function ReplyBubble({ voice }: { voice: Voice }) {
  const r = voice.reply!
  return (
    <div className="wk-reply glass" role="status" aria-live="polite" aria-label="Respuesta del asistente">
      <div className="wk-reply__head">
        <span className="wk-reply__icon" aria-hidden="true">
          <Sparkles size={14} />
        </span>
        <span className="wk-reply__q truncate">«{r.question}»</span>
        <IconButton label="Cerrar respuesta" variant="plain" size="sm" onClick={voice.dismissReply}>
          <X size={16} />
        </IconButton>
      </div>
      {r.busy ? (
        <div className="wk-reply__busy">
          <span className="wk-reply__dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Pensando…
        </div>
      ) : (
        <p className="wk-reply__text">{r.text}</p>
      )}
      {!r.busy && r.pending.length > 0 && (
        <div className="wk-reply__actions">
          <button type="button" className="wk-reply__btn" onClick={() => voice.answerReply(false)}>
            Cancelar
          </button>
          <button type="button" className="wk-reply__btn wk-reply__btn--ok" onClick={() => voice.answerReply(true)}>
            Confirmar
          </button>
        </div>
      )}
      {!r.busy && r.pending.length === 0 && (
        <button type="button" className="wk-reply__more" onClick={() => (voice.dismissReply(), openAssistant())}>
          Ver conversación
        </button>
      )}
    </div>
  )
}

function TextEntry({ voice }: { voice: Voice }) {
  const [text, setText] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
  }, [])
  return (
    <form
      className="wk-text glass"
      onSubmit={(e) => {
        e.preventDefault()
        voice.submitText(text)
        setText('')
      }}
    >
      <input
        ref={ref}
        className="wk-text__input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="8 con 70 · igual · o pregúntame"
        aria-label="Serie o comando"
        enterKeyHint="send"
        autoComplete="off"
        autoCapitalize="off"
      />
      <IconButton label="Enviar" variant="glass" size="sm" type="submit" disabled={!text.trim()}>
        <Send size={18} />
      </IconButton>
      <IconButton label="Cerrar" variant="plain" size="sm" onClick={() => voice.setTextOpen(false)}>
        <X size={18} />
      </IconButton>
    </form>
  )
}
