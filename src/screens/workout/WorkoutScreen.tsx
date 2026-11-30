import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'wouter'
import { Check, ChevronDown, Ellipsis, Plus } from 'lucide-react'
import { Button, IconButton, toast } from '@/ui'
import { getExercise, useApp, useSessions, allExercises } from '@/store/app'
import { getCursorInfo } from '@/lib/workout/engine'
import { elapsedSeconds, useElapsed } from '@/lib/workout/useElapsed'
import { useWakeLock } from '@/lib/workout/useWakeLock'
import { cue } from '@/lib/audio'
import { formatClock, formatDuration } from '@/lib/date'
import { suggestAddOns } from '@/lib/recommend'
import { muscleSets } from '@/lib/stats'
import { isSensitive, persona, pickSetMoment, resolveTone, type PersonaCtx } from '@/lib/persona'
import { formatParsed, isTTSSupported, parsedToLogInput, speak, unlockMediaOnFirstGesture, type ParsedCommand, type ParsedSet } from '@/lib/voice'
import type { LogSetInput, SetLog, SetSource, VoiceContext, WorkoutSession } from '@/lib/types'
import { ExercisePicker } from '@/screens/exercises/ExercisePicker'
import { ExerciseBlock } from './ExerciseBlock'
import { RestView } from './RestView'
import { CompleteView, NothingToDo } from './CompleteView'
import { RepCounter } from './RepCounter'
import { TechniqueSheet } from './TechniqueSheet'
import { SwapSheet, useAlternatives } from './SwapSheet'
import { OverviewSheet } from './OverviewSheet'
import { EditSetSheet } from './EditSetSheet'
import { DiscardSheet, FinishSheet, MenuSheet, NotesSheet } from './SessionSheets'
import { WorkoutBottom } from './VoiceDock'
import { AssistantWorkoutButton } from '@/screens/assistant'
import { useVoice } from './useVoice'
import { createTapGuard } from './tapGuard'
import { pickRelated, relatedCaption } from './related'
import {
  compareToPrevious,
  kindOfExercise,
  lastDoneSet,
  lastPerformance,
  loggedSets,
  recentSummaryFor,
  remainingSets,
  formatSetValues,
  segments,
  type SetValues,
} from './helpers'
import './workout.css'

type Sheet = null | 'menu' | 'technique' | 'swap' | 'swapPicker' | 'add' | 'overview' | 'finish' | 'discard' | 'notes'
type Edits = { key: string } & Partial<SetValues>

const keyOf = (s: WorkoutSession): string => {
  const info = getCursorInfo(s)
  const set = info.exercise?.sets[info.setIndex]
  return info.exercise && set ? `${info.exercise.id}:${set.id}` : ''
}

/** Values shown in the steppers: edits made to the current set, else the set's own prefill. */
function resolveValues(session: WorkoutSession, edits: Edits): SetValues {
  const info = getCursorInfo(session)
  const se = info.exercise
  const cur = se?.sets[info.setIndex]
  const e = edits.key === keyOf(session) ? edits : null
  const pick = <K extends keyof SetValues>(k: K, fallback: SetValues[K]): SetValues[K] => (e && e[k] !== undefined ? (e[k] as SetValues[K]) : fallback)
  return {
    weight: pick('weight', cur?.weight ?? null),
    reps: pick('reps', cur?.reps ?? null),
    seconds: pick('seconds', cur?.seconds ?? se?.target.targetSeconds ?? null),
  }
}

/** Ticks once a second on its own, so the rest of the workout screen does not re-render with it. */
function ElapsedClock({ since }: { since: number }) {
  return <>{formatClock(useElapsed(since))}</>
}

export default function WorkoutScreen() {
  const [, navigate] = useLocation()
  const session = useApp((s) => s.activeSession)
  const finishing = useRef(false)

  useEffect(() => {
    if (!session && !finishing.current) navigate('/', { replace: true })
  }, [session, navigate])

  if (!session) return null
  return <Workout session={session} finishing={finishing} />
}

function Workout({ session, finishing }: { session: WorkoutSession; finishing: React.MutableRefObject<boolean> }) {
  const [, navigate] = useLocation()
  const settings = useApp((s) => s.settings)
  const profile = useApp((s) => s.profile)
  const history = useSessions()

  const [sheet, setSheet] = useState<Sheet>(null)
  const [editIdx, setEditIdx] = useState<number | null>(null)
  const [counting, setCounting] = useState(false)
  const [prFlash, setPrFlash] = useState(false)
  const [edits, setEdits] = useState<Edits>({ key: '' })
  const editsRef = useRef(edits)
  editsRef.current = edits
  const prTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const tapOk = useRef(createTapGuard()).current
  const tone = resolveTone(settings.coachTone)
  const firstName = profile.name?.trim().split(/\s+/)[0]
  /** The phrase for a moment in the user's tone (friend rotates, neutral = the plain copy). */
  const line = useCallback((moment: Parameters<typeof persona.line>[0], ctx: PersonaCtx = {}) => persona.line(moment, { name: firstName, ...ctx }, tone), [tone, firstName])
  /** Short spoken line; only with voice announcements on (tts cancels the previous utterance). */
  const speakLine = useCallback(
    (spoken: string) => {
      if (spoken && settings.voiceAnnouncements && isTTSSupported()) void speak(spoken, { lang: settings.speechLang })
    },
    [settings.voiceAnnouncements, settings.speechLang],
  )

  useWakeLock(settings.keepAwake)
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])
  useEffect(() => unlockMediaOnFirstGesture(), [])
  useEffect(() => () => clearTimeout(prTimer.current), [])

  // the 1 Hz clock lives in <ElapsedClock/>; this (big) component only needs a one-off value for the finish screen
  const elapsed = elapsedSeconds(session.startedAt, Date.now())
  const info = useMemo(() => getCursorInfo(session), [session])
  const se = info.exercise
  const exercise = se ? getExercise(se.exerciseId) : undefined
  const kind = kindOfExercise(exercise, se ?? undefined)
  const values = useMemo(() => resolveValues(session, edits), [session, edits])
  const resting = !!session.rest
  const exerciseCount = session.exercises.length
  const logged = loggedSets(session)
  const segs = useMemo(() => segments(session), [session])
  const last = useMemo(
    () => (se ? lastPerformance(history, se.exerciseId, session.unit, session.id) : null),
    [history, se, session.unit, session.id],
  )
  const lastRef = useRef(last)
  lastRef.current = last
  const sessionIds = useMemo(() => session.exercises.map((e) => e.exerciseId), [session.exercises])
  const swapOptions = useAlternatives(se?.exerciseId, profile.equipment, sessionIds)
  const sessionKey = sessionIds.join('|')
  const related = useMemo(
    () => pickRelated(se?.exerciseId, allExercises(), profile.equipment, sessionIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [se?.exerciseId, profile.equipment, sessionKey],
  )
  const addOnIds = useMemo(() => {
    if (sheet !== 'add') return []
    return suggestAddOns(sessionIds, muscleSets(history, getExercise, 7), allExercises(), profile.equipment, 6).map((e) => e.id)
  }, [sheet, sessionIds, history, profile.equipment])

  // friendly line for the first set of an exercise (the very first one of the workout greets instead)
  const quipKey = se && !resting && info.setNumber === 1 && !info.isFinished ? `${se.id}:${logged === 0 && info.exIndex === 0 ? 'start' : 'ex'}` : ''
  const quip = useMemo(() => {
    if (!quipKey || tone !== 'friend') return ''
    return quipKey.endsWith(':start') ? line('workout_start', { routine: session.name }).text : line('exercise_start', { exercise: exercise?.name }).text
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quipKey, tone])
  // the workout greeting is also spoken once, only right after the workout started
  const greeted = useRef(false)
  useEffect(() => {
    if (greeted.current) return
    greeted.current = true
    const s = useApp.getState().activeSession
    if (tone !== 'friend' || !s || s.rest || loggedSets(s) > 0 || Date.now() - s.startedAt > 15_000) return
    speakLine(persona.line('workout_start', { name: firstName, routine: s.name }, tone).spoken)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // headline of the "all done" screen (stable while the clock ticks)
  const doneKey = exerciseCount > 0 && info.isFinished && logged > 0
  const doneLine = useMemo(() => {
    if (!doneKey) return ''
    const prs = session.exercises.reduce((n, e) => n + e.sets.filter((x) => x.isPR).length, 0)
    return persona.line('workout_done', { name: firstName, sets: logged, minutes: Math.round(elapsed / 60), duration: formatDuration(elapsed), prs }, tone).text
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneKey, tone])

  const patchValues = useCallback((patch: Partial<SetValues>) => {
    const s = useApp.getState().activeSession
    if (!s) return
    const key = keyOf(s)
    setEdits((prev) => ({ ...(prev.key === key ? prev : { key }), ...patch }))
  }, [])

  /* ------------------------------ actions ------------------------------ */

  const undo = useCallback(() => {
    useApp.getState().undoLastSet()
    setPrFlash(false)
  }, [])

  const logCurrent = useCallback(
    (over: Partial<SetValues> = {}, source: SetSource = 'tap') => {
      const st = useApp.getState()
      const s = st.activeSession
      if (!s) return
      const cinfo = getCursorInfo(s)
      const cse = cinfo.exercise
      if (!cse) return
      const ex = getExercise(cse.exerciseId)
      const k = kindOfExercise(ex, cse)
      const v = { ...resolveValues(s, editsRef.current), ...over }
      const input: LogSetInput = { source }
      if (k === 'time') input.seconds = v.seconds
      else {
        if (k === 'weight_reps') input.weight = v.weight
        input.reps = v.reps
      }
      const res = st.logSet(input)
      if (!res) return
      const sets = res.session.exercises[cinfo.exIndex]?.sets ?? []
      let idx = cinfo.setIndex
      sets.forEach((x, i) => {
        if (x.done && (x.completedAt ?? 0) >= (sets[idx]?.completedAt ?? 0)) idx = i
      })
      const logged: SetLog | undefined = sets[idx]
      const label = logged ? formatSetValues(logged, k, s.unit) : ''
      const opts = { sound: settings.sounds, vibration: settings.vibration }
      const at = logged?.completedAt ?? Number.POSITIVE_INFINITY
      const earlier = sets.filter((x, i) => i !== idx && x.done && !x.isWarmup && (x.completedAt ?? 0) <= at).sort((x, y) => (x.completedAt ?? 0) - (y.completedAt ?? 0))
      const trend = logged ? compareToPrevious(logged, earlier, lastRef.current, k) : { heavier: false, moreReps: false }
      const moment = pickSetMoment({ isPR: res.isPR, exerciseCompleted: res.exerciseCompleted, heavier: trend.heavier, moreReps: trend.moreReps })
      const l = line(moment, { exercise: ex?.name ?? 'Ejercicio', label, setNumber: idx + 1, totalSets: sets.length })
      // friend tone speaks the confirmation for voice-logged sets and records; tapping stays silent (as before)
      const speakIt = tone === 'friend' && (source === 'voice' || source === 'text' || res.isPR)
      if (res.isPR) {
        cue('pr', opts)
        toast.pr(l.text, { actionLabel: 'Deshacer', onAction: undo })
        setPrFlash(true)
        clearTimeout(prTimer.current)
        prTimer.current = setTimeout(() => setPrFlash(false), 5000)
      } else {
        cue('success', opts)
        toast.success(l.text, { actionLabel: 'Deshacer', onAction: undo })
        setPrFlash(false)
      }
      if (tone === 'friend' && res.workoutCompleted) {
        const prs = res.session.exercises.reduce((n, e) => n + e.sets.filter((x) => x.isPR).length, 0)
        const done = line('workout_done', { sets: loggedSets(res.session), minutes: Math.max(1, Math.round((Date.now() - s.startedAt) / 60000)), prs }).spoken
        // a record on the very last set is still celebrated aloud, before the wrap-up
        speakLine(res.isPR ? `${l.spoken} ${done}` : done)
      } else if (speakIt) speakLine(l.spoken)
      if (!res.workoutCompleted && settings.autoStartRest && res.restSec > 0) st.startRest(res.restSec)
    },
    [settings.sounds, settings.vibration, settings.autoStartRest, undo, line, speakLine, tone],
  )

  const requestFinish = useCallback(() => setSheet('finish'), [])

  const doFinish = () => {
    finishing.current = true
    setSheet(null)
    const done = useApp.getState().finishWorkout()
    if (done) navigate(`/summary/${done.id}`, { replace: true })
    else {
      toast.show('No había series que guardar.')
      navigate('/', { replace: true })
    }
  }

  const doDiscard = () => {
    finishing.current = true
    setSheet(null)
    useApp.getState().discardWorkout()
    navigate('/', { replace: true })
  }

  const skipCurrent = () => {
    const exIndex = getCursorInfo(useApp.getState().activeSession ?? session).exIndex
    useApp.getState().skipExercise(exIndex)
    toast.show(line('skipped').text, { actionLabel: 'Deshacer', onAction: () => useApp.getState().setCursor(exIndex) })
  }

  const swapTo = (id: string) => {
    useApp.getState().swapExercise(info.exIndex, id)
    setSheet(null)
    toast.show(line('swap_done', { exercise: getExercise(id)?.name ?? 'otro ejercicio' }).text)
  }

  /**
   * Quick swap from «Similares»: same slot, same sets / rep range / rest. «Deshacer» restores the
   * exact previous state when nothing happened since; otherwise it swaps back to the original.
   */
  const quickSwap = (id: string) => {
    const st = useApp.getState()
    const before = st.activeSession
    if (!before) return
    const exIndex = getCursorInfo(before).exIndex
    const fromId = before.exercises[exIndex]?.exerciseId
    if (!fromId || fromId === id) return
    st.swapExercise(exIndex, id)
    const after = useApp.getState().activeSession
    if (!after || after.exercises === before.exercises) return
    toast.show(line('swap_done', { exercise: getExercise(id)?.name ?? 'otro ejercicio' }).text, {
      actionLabel: 'Deshacer',
      onAction: () => {
        const cur = useApp.getState()
        const now = cur.activeSession
        if (!now) return
        if (now.exercises === after.exercises) {
          cur.patchActive({ exercises: before.exercises, cursor: before.cursor })
          return
        }
        const at = now.exercises.findIndex((e, i) => e.exerciseId === id && (i === exIndex || i === exIndex + 1))
        if (at >= 0) cur.swapExercise(at, fromId)
      },
    })
  }

  const addExercise = (id: string) => {
    const wasFinished = info.isFinished
    useApp.getState().addExercise(id)
    setSheet(null)
    if (wasFinished) {
      const n = useApp.getState().activeSession?.exercises.length ?? 0
      if (n > 0) useApp.getState().setCursor(n - 1)
    }
    toast.success(line('exercise_added', { exercise: getExercise(id)?.name ?? 'Ejercicio', short: true }).text)
  }

  const saveNote = (text: string) => {
    const st = useApp.getState()
    const s = st.activeSession
    if (!s) return
    const exIndex = getCursorInfo(s).exIndex
    st.patchActive({
      exercises: s.exercises.map((e, i) => {
        if (i !== exIndex) return e
        const copy = { ...e }
        if (text) copy.note = text
        else delete copy.note
        return copy
      }),
    })
  }

  /* ------------------------------ voice ------------------------------ */

  const runCommand = (cmd: ParsedCommand) => {
    const st = useApp.getState()
    const s = st.activeSession
    if (!s) return
    const cinfo = getCursorInfo(s)
    const hint = (msg?: string) => toast.show(msg ?? formatParsed(cmd, s.unit), { duration: 1600 })
    switch (cmd.command) {
      case 'next':
        if (s.rest) {
          st.endRest()
          hint(line('rest_skipped').text)
        } else if (cinfo.isFinished) hint('Ya terminaste. Toca «Ver resumen».')
        else logCurrent({}, 'voice')
        break
      case 'repeat': {
        if (s.rest) st.endRest()
        const prev = cinfo.exercise ? lastDoneSet(cinfo.exercise) : null
        logCurrent(prev ? { weight: prev.weight, reps: prev.reps, seconds: prev.seconds ?? null } : {}, 'voice')
        break
      }
      case 'skip':
        skipCurrent()
        break
      case 'undo':
        undo()
        hint(line('undo').text)
        break
      case 'rest':
        st.startRest(cmd.seconds ?? cinfo.exercise?.target.restSec ?? st.settings.defaultRestSec)
        hint()
        break
      case 'skip_rest':
        if (s.rest) st.endRest()
        hint(line('rest_skipped').text)
        break
      case 'add_time':
        if (s.rest) {
          st.adjustRest(cmd.seconds ?? 30)
          hint()
        } else hint('No hay un descanso en curso')
        break
      case 'finish':
        requestFinish()
        break
      case 'technique':
        setSheet('technique')
        break
      case 'swap':
        setSheet('swap')
        break
    }
  }

  const voice = useVoice({
    lang: settings.speechLang,
    haptics: settings.vibration,
    unit: session.unit,
    getContext: (): VoiceContext => {
      const s = useApp.getState().activeSession ?? session
      const cinfo = getCursorInfo(s)
      const v = resolveValues(s, editsRef.current)
      return {
        lastWeight: v.weight,
        lastReps: v.reps,
        unit: s.unit,
        kind: kindOfExercise(cinfo.exercise ? getExercise(cinfo.exercise.exerciseId) : undefined, cinfo.exercise ?? undefined),
      }
    },
    onSet: (p: ParsedSet) => {
      const inp = parsedToLogInput(p, session.unit)
      const over: Partial<SetValues> = {}
      if (inp.weight != null) over.weight = inp.weight
      if (inp.reps != null) over.reps = inp.reps
      if (inp.seconds != null) over.seconds = inp.seconds
      logCurrent(over, voiceRef.current?.hold.supported === false ? 'text' : 'voice')
    },
    onEdit: (p: ParsedSet) => {
      const inp = parsedToLogInput(p, session.unit)
      const patch: Partial<SetValues> = {}
      if (inp.weight != null) patch.weight = inp.weight
      if (inp.reps != null) patch.reps = inp.reps
      if (inp.seconds != null) patch.seconds = inp.seconds
      patchValues(patch)
    },
    onCommand: runCommand,
    onUnknown: (raw) => {
      const l = line('unknown_voice', { userText: raw })
      toast.show(l.text, { duration: 2400 })
      if (tone === 'friend' && !isSensitive(raw)) speakLine(l.spoken)
    },
    onError: (message) => toast.error(message),
  })
  const voiceRef = useRef(voice)
  voiceRef.current = voice

  /* ------------------------------ render ------------------------------ */

  const empty = exerciseCount === 0
  const finished = !empty && info.isFinished
  const nothingDone = finished && logged === 0
  const next = info.next && info.next.exIndex !== info.exIndex ? info.next : null
  const nextName = next ? (getExercise(next.exercise.exerciseId)?.name ?? null) : null

  let primary: React.ReactNode
  if (resting) {
    primary = (
      <Button variant="rest" size="xl" block onClick={() => tapOk() && useApp.getState().endRest()}>
        Saltar descanso
      </Button>
    )
  } else if (empty || nothingDone) {
    primary = (
      <Button variant="primary" size="xl" block icon={<Plus size={28} />} onClick={() => setSheet('add')}>
        Añadir ejercicio
      </Button>
    )
  } else if (finished) {
    primary = (
      <Button variant="primary" size="xl" block onClick={() => tapOk() && doFinish()}>
        Ver resumen
      </Button>
    )
  } else {
    primary = (
      <Button variant="primary" size="xl" block icon={<Check size={30} strokeWidth={3} />} onClick={() => tapOk() && logCurrent()}>
        Serie hecha
      </Button>
    )
  }

  return (
    <main className="screen screen--full wk">
      <header className="wk-top">
        <IconButton label="Minimizar entreno" variant="glass" onClick={() => navigate('/')}>
          <ChevronDown size={24} />
        </IconButton>
        <div className="wk-top__mid">
          <div className="wk-top__time num" role="timer" aria-label="Tiempo de entreno">
            <ElapsedClock since={session.startedAt} />
          </div>
          <div className="wk-top__name truncate">{session.name}</div>
        </div>
        <IconButton label="Más opciones" variant="glass" onClick={() => setSheet('menu')}>
          <Ellipsis size={22} />
        </IconButton>
      </header>

      {exerciseCount > 0 && (
        <button type="button" className="wk-seg" onClick={() => setSheet('overview')} aria-label={`Progreso: ${info.doneSets} de ${info.totalSessionSets} series. Ver todos los ejercicios`}>
          {segs.map((g, i) => (
            <span key={i} className={`wk-seg__item ${g.current ? 'wk-seg__item--cur' : ''} ${g.skipped ? 'wk-seg__item--skip' : ''}`}>
              <span style={{ width: `${Math.round(g.fill * 100)}%` }} />
            </span>
          ))}
        </button>
      )}

      <div className="wk-content">
        {resting ? (
          <RestView session={session} />
        ) : empty ? (
          <NothingToDo onAdd={() => setSheet('add')} onDiscard={() => setSheet('discard')} />
        ) : nothingDone ? (
          <NothingToDo onAdd={() => setSheet('add')} onDiscard={() => setSheet('discard')} />
        ) : finished ? (
          <CompleteView
            logged={logged}
            durationSec={elapsed}
            line={doneLine}
            onAdd={() => setSheet('add')}
            onOverview={() => setSheet('overview')}
          />
        ) : (
          <ExerciseBlock
            info={info}
            exercise={exercise}
            kind={kind}
            unit={session.unit}
            exerciseCount={exerciseCount}
            last={last}
            nextName={nextName}
            nextSetsCount={next?.exercise.sets.length ?? 0}
            values={values}
            onValues={patchValues}
            prFlash={prFlash}
            sound={settings.sounds}
            vibration={settings.vibration}
            onEditSet={(i) => setEditIdx(i)}
            onJump={(i) => useApp.getState().setCursor(info.exIndex, i)}
            onAddSet={() => useApp.getState().addSet(info.exIndex)}
            onTechnique={() => setSheet('technique')}
            onSwap={() => setSheet('swap')}
            onSkip={skipCurrent}
            onNotes={() => setSheet('notes')}
            onCount={() => setCounting(true)}
            related={related}
            relatedCaption={relatedCaption(se?.exerciseId, related)}
            onPickRelated={quickSwap}
            quip={quip}
          />
        )}
      </div>

      <WorkoutBottom voice={voice}>
        {primary}
        <AssistantWorkoutButton />
      </WorkoutBottom>

      {counting && se && (
        <RepCounter
          title={exercise?.name ?? 'Ejercicio'}
          subtitle={`Serie ${info.setNumber} de ${info.totalSets}`}
          vibration={settings.vibration}
          onClose={() => setCounting(false)}
          onDone={(reps) => {
            patchValues({ reps })
            setCounting(false)
          }}
        />
      )}

      <MenuSheet
        open={sheet === 'menu'}
        onClose={() => setSheet(null)}
        canRest={!resting && !empty}
        onAdd={() => setSheet('add')}
        onOverview={() => setSheet('overview')}
        onRest={() => {
          setSheet(null)
          useApp.getState().startRest(se?.target.restSec ?? settings.defaultRestSec)
        }}
        onFinish={requestFinish}
        onDiscard={() => setSheet('discard')}
      />
      <TechniqueSheet
        key={se?.exerciseId}
        open={sheet === 'technique'}
        onClose={() => setSheet(null)}
        exercise={exercise}
        profile={profile}
        recentSummary={recentSummaryFor(last, exercise, session.unit)}
      />
      <SwapSheet
        open={sheet === 'swap'}
        onClose={() => setSheet(null)}
        exerciseName={exercise?.name ?? 'este ejercicio'}
        options={swapOptions}
        onPick={swapTo}
        onSearch={() => setSheet('swapPicker')}
      />
      <ExercisePicker
        open={sheet === 'swapPicker'}
        onClose={() => setSheet(null)}
        onPick={swapTo}
        title="Cambiar ejercicio"
        excludeIds={sessionIds}
        recommendedIds={swapOptions.map((e) => e.id)}
      />
      <ExercisePicker
        open={sheet === 'add'}
        onClose={() => setSheet(null)}
        onPick={addExercise}
        title="Añadir ejercicio"
        excludeIds={sessionIds}
        recommendedIds={addOnIds}
      />
      <OverviewSheet
        open={sheet === 'overview'}
        onClose={() => setSheet(null)}
        session={session}
        onJump={(i) => {
          useApp.getState().setCursor(i)
          setSheet(null)
        }}
        onMove={(a, b) => useApp.getState().moveExercise(a, b)}
        onSkip={(i) => useApp.getState().skipExercise(i)}
        onAdd={() => setSheet('add')}
      />
      <EditSetSheet
        session={session}
        exIndex={info.exIndex}
        setIndex={editIdx}
        onClose={() => setEditIdx(null)}
        onSave={(e, i, patch) => useApp.getState().updateActiveSet(e, i, patch)}
        onDelete={(e, i) => useApp.getState().removeSet(e, i)}
      />
      <FinishSheet
        open={sheet === 'finish'}
        onClose={() => setSheet(null)}
        remaining={remainingSets(session)}
        logged={logged}
        onFinish={doFinish}
        onDiscard={doDiscard}
      />
      <DiscardSheet open={sheet === 'discard'} onClose={() => setSheet(null)} logged={logged} onDiscard={doDiscard} />
      <NotesSheet
        open={sheet === 'notes'}
        onClose={() => setSheet(null)}
        title={exercise?.name ?? 'Ejercicio'}
        initial={se?.note ?? ''}
        onSave={saveNote}
      />
    </main>
  )
}
