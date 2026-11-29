/**
 * Voice / text input for the live workout: hold-to-talk (or a text box when speech recognition is
 * unsupported) → parseUtterance (local, instant, no network) → either a pending set confirmation (auto-commits
 * after 1.2 s unless cancelled / edited) or an immediate command. Anything else ("cámbiame este por algo sin barra",
 * "¿cómo respiro?") is forwarded to the assistant right here; its short answer is shown (and spoken) in the dock.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'wouter'
import type { Unit, VoiceContext } from '@/lib/types'
import { confirmAssistantAction, rejectAssistantAction, sendToAssistant, toSpokenText, type PendingAction } from '@/lib/agent'
import { useAssistantUi } from '@/screens/assistant/assistantStore'
import {
  cancelSpeech,
  formatParsed,
  isTTSSupported,
  speak,
  parseUtterance,
  pickBestTranscript,
  useHoldToTalk,
  type HoldToTalk,
  type ParsedCommand,
  type ParsedSet,
} from '@/lib/voice'

export const AUTO_CONFIRM_MS = 1200
/** Parses below this confidence wait for an explicit tap. */
export const MIN_AUTO_CONFIDENCE = 0.7

export interface PendingSet {
  id: number
  parsed: ParsedSet
  label: string
  raw: string
  auto: boolean
}

/** Answer of the assistant to a forwarded utterance, shown compactly above the bottom bar. */
export interface VoiceReply {
  id: number
  question: string
  busy: boolean
  text: string
  pending: PendingAction[]
}

/** A forwarded answer with nothing to decide disappears on its own: long enough to read it (6–20 s). */
export const REPLY_MS = 6000
export const replyMs = (chars: number): number => Math.min(20_000, Math.max(REPLY_MS, chars * 70))

export interface VoiceOptions {
  lang: string
  haptics: boolean
  unit: Unit
  getContext: () => VoiceContext
  onSet: (p: ParsedSet) => void
  onEdit: (p: ParsedSet) => void
  onCommand: (p: ParsedCommand) => void
  /** Called for input that is neither a set nor a command when forwarding is off (or the assistant is busy). */
  onUnknown: (raw: string) => void
  onError: (message: string) => void
  /** Send anything that is not a set/command to the assistant (default true). */
  forwardUnknown?: boolean
}

export interface Voice {
  hold: HoldToTalk
  pending: PendingSet | null
  confirm: () => void
  cancel: () => void
  edit: () => void
  textOpen: boolean
  setTextOpen: (v: boolean) => void
  submitText: (text: string) => void
  /** Assistant answer to the last forwarded utterance. */
  reply: VoiceReply | null
  dismissReply: () => void
  answerReply: (yes: boolean) => void
}

export function useVoice(options: VoiceOptions): Voice {
  const optsRef = useRef(options)
  optsRef.current = options

  const [pending, setPending] = useState<PendingSet | null>(null)
  const pendingRef = useRef<PendingSet | null>(null)
  const seq = useRef(0)
  const [textOpen, setTextOpen] = useState(false)
  const [, navigate] = useLocation()
  const navRef = useRef(navigate)
  navRef.current = navigate
  const [reply, setReply] = useState<VoiceReply | null>(null)
  const replyRef = useRef<VoiceReply | null>(null)
  const putReply = useCallback((r: VoiceReply | null) => {
    replyRef.current = r
    setReply(r)
  }, [])
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  /** Not a set nor a command: ask the assistant without leaving the workout. */
  const forward = useCallback(
    async (raw: string, spoken: boolean) => {
      const id = ++seq.current
      putReply({ id, question: raw, busy: true, text: '', pending: [] })
      const ui = useAssistantUi.getState()
      let r: Awaited<ReturnType<typeof sendToAssistant>> = null
      try {
        r = await sendToAssistant(raw, { source: spoken ? 'voice' : 'text', navigate: (to) => navRef.current(to), noAI: !ui.useAI, ctx: { route: '/workout' } })
      } catch {
        r = null
      }
      if (!mounted.current || replyRef.current?.id !== id) return
      if (!r) {
        putReply(null)
        optsRef.current.onUnknown(raw)
        return
      }
      if (r.source === 'aborted' || !r.text) return putReply(null)
      putReply({ id, question: raw, busy: false, text: r.text, pending: r.pending })
      if (spoken && ui.voiceReplies && isTTSSupported()) {
        const say = toSpokenText(r.text)
        if (say) void speak(say, { lang: optsRef.current.lang })
      }
    },
    [putReply],
  )

  const dismissReply = useCallback(() => {
    const r = replyRef.current
    if (r) for (const p of r.pending) rejectAssistantAction(p.id, true)
    cancelSpeech()
    putReply(null)
  }, [putReply])

  const answerReply = useCallback(
    (yes: boolean) => {
      const r = replyRef.current
      if (!r || !r.pending.length) return
      const p = r.pending[0]
      if (!yes) {
        rejectAssistantAction(p.id, true)
        return putReply(null)
      }
      const summary = confirmAssistantAction(p.id, (to) => navRef.current(to))
      putReply({ ...r, busy: false, text: summary, pending: r.pending.slice(1) })
    },
    [putReply],
  )

  const setPend = useCallback((p: PendingSet | null) => {
    pendingRef.current = p
    setPending(p)
  }, [])

  const handleText = useCallback(
    (text: string, alts?: string[], spoken = false) => {
      const o = optsRef.current
      const ctx = o.getContext()
      const best = pickBestTranscript(alts && alts.length ? alts : [text], ctx)
      const raw = best?.text ?? text
      const parsed = best?.parsed ?? parseUtterance(text, ctx)
      if (parsed.type === 'set') {
        // a new utterance replaces (and first commits) a pending one
        const prev = pendingRef.current
        if (prev) {
          setPend(null)
          o.onSet(prev.parsed)
        }
        setPend({
          id: ++seq.current,
          parsed,
          raw,
          label: formatParsed(parsed, o.unit),
          auto: parsed.confidence >= MIN_AUTO_CONFIDENCE,
        })
      } else if (parsed.type === 'command') {
        o.onCommand(parsed)
      } else if (o.forwardUnknown === false) {
        o.onUnknown(raw)
      } else {
        void forward(raw, spoken)
      }
    },
    [setPend, forward],
  )

  const hold = useHoldToTalk({
    lang: options.lang,
    haptics: options.haptics,
    onResult: (text, alts) => handleText(text, alts, true),
    onError: (message) => optsRef.current.onError(message),
  })

  const confirm = useCallback(() => {
    const p = pendingRef.current
    if (!p) return
    setPend(null)
    optsRef.current.onSet(p.parsed)
  }, [setPend])

  const cancel = useCallback(() => setPend(null), [setPend])

  const edit = useCallback(() => {
    const p = pendingRef.current
    if (!p) return
    setPend(null)
    optsRef.current.onEdit(p.parsed)
  }, [setPend])

  const submitText = useCallback(
    (text: string) => {
      const t = text.trim()
      if (!t) return
      setTextOpen(false)
      handleText(t)
    },
    [handleText],
  )

  // auto-commit after a short window to cancel or edit
  const pendingId = pending?.id
  const pendingAuto = pending?.auto
  useEffect(() => {
    if (pendingId === undefined || !pendingAuto) return
    const t = setTimeout(confirm, AUTO_CONFIRM_MS)
    return () => clearTimeout(t)
  }, [pendingId, pendingAuto, confirm])

  // pressing the mic again commits whatever was pending (and clears an old answer)
  const listening = hold.listening
  useEffect(() => {
    if (!listening) return
    confirm()
    if (replyRef.current && !replyRef.current.busy && !replyRef.current.pending.length) putReply(null)
  }, [listening, confirm, putReply])

  // an answer with nothing to decide fades away by itself
  const replyId = reply?.id
  const replyIdle = !!reply && !reply.busy && reply.pending.length === 0
  const replyLen = reply?.text.length ?? 0
  useEffect(() => {
    if (replyId === undefined || !replyIdle) return
    const t = setTimeout(() => {
      if (replyRef.current?.id === replyId) putReply(null)
    }, replyMs(replyLen))
    return () => clearTimeout(t)
  }, [replyId, replyIdle, replyLen, putReply])

  return { hold, pending, confirm, cancel, edit, textOpen, setTextOpen, submitText, reply, dismissReply, answerReply }
}
