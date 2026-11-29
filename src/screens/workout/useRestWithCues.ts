import { cue } from '@/lib/audio'
import { speak } from '@/lib/voice'
import { persona, resolveTone } from '@/lib/persona'
import { notify } from '@/lib/workout/notify'
import { useRestTimer, type RestTimerState } from '@/lib/workout/useRestTimer'
import { getExercise, useApp } from '@/store/app'
import type { RestState } from '@/lib/types'
import { restEndLine } from './helpers'

/** A rest that ended this long ago (e.g. reopening the app) is closed silently. */
const STALE_END_MS = 4000
/** The «ya casi» line is spoken this many seconds before the end (the 3-2-1 beeps stay clear of it). */
const HEADS_UP_SEC = 5
/** …and only in rests long enough for it not to be noise. */
const HEADS_UP_MIN_REST_SEC = 20

/**
 * Rest countdown + its side effects: 3-2-1 beeps, end beep/vibration, optional voice announcement and a
 * system notification when the page is hidden. At 0 the rest is closed so the next set is ready.
 * Mounted by the workout screen and by the floating pill (never both at once).
 */
export function useRestWithCues(rest: RestState | null | undefined): RestTimerState {
  const settings = useApp((s) => s.settings)
  const restDuration = rest?.durationSec ?? 0
  return useRestTimer(rest, {
    onTick: (sec) => {
      if (sec <= 3 && settings.countdownBeeps) cue('tick', { sound: settings.sounds, vibration: false })
      const tone = resolveTone(settings.coachTone)
      if (sec === HEADS_UP_SEC && tone === 'friend' && settings.voiceAnnouncements && restDuration >= HEADS_UP_MIN_REST_SEC) {
        const heads = persona.line('rest_ending', {}, tone)
        if (heads.spoken) void speak(heads.spoken, { lang: settings.speechLang })
      }
    },
    onEnd: ({ lateMs }) => {
      const st = useApp.getState()
      const s = st.activeSession
      if (!s?.rest) return
      if (lateMs <= STALE_END_MS) {
        cue('end', { sound: settings.sounds, vibration: settings.vibration })
        const line = restEndLine(s, (id) => getExercise(id)?.name ?? 'siguiente ejercicio', resolveTone(settings.coachTone))
        if (settings.voiceAnnouncements) void speak(line.spoken, { lang: settings.speechLang })
        void notify(line.title ?? 'Descanso terminado', line.body ?? line.text)
      }
      st.endRest()
    },
  })
}
