/**
 * First run. Two calm screens, one primary path, ≤ 3 taps to a workout:
 *   1. Hero — "Continuar con Google" when the cloud is configured (restores the profile and goes
 *      straight to Home), otherwise "Empezar" as a guest. A quiet link restores a .json copy.
 *   2. "Tu perfil" — name (optional) + goal, days and place as big chips on ONE screen, with
 *      defaults preselected so "Continuar" works right away; "Saltar" uses the defaults.
 * Returning users never get here (App redirects /welcome → / once onboarded).
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useLocation } from 'wouter'
import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  Building2,
  CircleAlert,
  Dumbbell,
  Flame,
  HeartPulse,
  House,
  Lock,
  Mic,
  PersonStanding,
  Sparkles,
  Timer,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { Button, Spinner, toast } from '@/ui'
import { useApp } from '@/store/app'
import { useAuth, useAuthStore } from '@/store/auth'
import { describePlan } from '@/lib/planner'
import type { EquipmentProfile, Goal } from '@/lib/types'
import { parseImportText } from '@/screens/profile/importValidate'
import {
  completeQuickProfile,
  ensureDefaultPlan,
  finishOnboarding,
  firstName,
  quickProfileDefaults,
  toPlanInput,
  waitForRemoteData,
  type QuickProfile,
} from './welcomeLogic'
import './welcome.css'

type Step = 'hero' | 'profile'

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.64 4.1-5.35 4.1-3.22 0-5.85-2.67-5.85-5.95S8.78 6.28 12 6.28c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.68 3.7 14.55 2.75 12 2.75 6.9 2.75 2.75 6.9 2.75 12S6.9 21.25 12 21.25c5.35 0 8.9-3.76 8.9-9.05 0-.6-.06-1.07-.15-1.5z" />
    </svg>
  )
}

/* ------------------------------------------------------------------ hero demo */

/** What you can say to the assistant, and what the app does — cycles quietly in the hero. */
const DEMO: { said: string; done: string; icon: LucideIcon }[] = [
  { said: 'Un entreno de potencia para boxeo', done: 'Rutina lista · 6 ejercicios', icon: Sparkles },
  { said: 'Hice 8 repeticiones con 70 kilos', done: 'Guardado 70 kg × 8 · descanso 1:30', icon: Timer },
  { said: 'Rutina rápida de piernas, 20 minutos', done: 'Lista para empezar · 5 ejercicios', icon: Zap },
]

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

function VoiceDemo() {
  const [i, setI] = useState(0)
  useEffect(() => {
    if (prefersReducedMotion()) return
    const id = setInterval(() => setI((n) => (n + 1) % DEMO.length), 3600)
    return () => clearInterval(id)
  }, [])
  const d = DEMO[i]
  const Icon = d.icon
  return (
    <div className="wl-demo glass" aria-hidden="true">
      <div className="wl-demo__said" key={`s${i}`}>
        <span className="wl-demo__mic">
          <Mic size={15} />
        </span>
        <span className="wl-demo__quote">«{d.said}»</span>
        <AudioLines size={16} className="wl-demo__wave" />
      </div>
      <div className="wl-demo__done" key={`d${i}`}>
        <Icon size={15} />
        {d.done}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ profile step */

const GOALS: { value: Goal; label: string; icon: LucideIcon }[] = [
  { value: 'muscle', label: 'Ganar músculo', icon: Dumbbell },
  { value: 'strength', label: 'Ganar fuerza', icon: Zap },
  { value: 'fat_loss', label: 'Perder grasa', icon: Flame },
  { value: 'health', label: 'Salud', icon: HeartPulse },
]
const DAYS = [2, 3, 4, 5, 6]
const PLACES: { value: EquipmentProfile; label: string; icon: LucideIcon }[] = [
  { value: 'gym', label: 'Gimnasio', icon: Building2 },
  { value: 'home_dumbbells', label: 'Casa', icon: House },
  { value: 'bodyweight', label: 'Sin equipo', icon: PersonStanding },
]

function ChoiceGroup<T extends string | number>({
  label,
  options,
  value,
  onChange,
  className = '',
}: {
  label: string
  options: { value: T; label: string; icon?: LucideIcon; aria?: string }[]
  value: T
  onChange: (v: T) => void
  className?: string
}) {
  const id = `wl-g-${label.replace(/\W+/g, '-').toLowerCase()}`
  const groupRef = useRef<HTMLDivElement>(null)
  // ARIA radio pattern: one tab stop (the checked option); arrows move and select, wrapping; Home/End jump
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = options.findIndex((o) => o.value === value)
    let next = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % options.length
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + options.length) % options.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = options.length - 1
    if (next < 0) return
    e.preventDefault()
    onChange(options[next].value)
    groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
  }
  return (
    <div className="wl-group">
      <div className="wl-group__label" id={id}>
        {label}
      </div>
      <div ref={groupRef} role="radiogroup" aria-labelledby={id} className={`wl-choices ${className}`} onKeyDown={onKeyDown}>
        {options.map((o) => {
          const Icon = o.icon
          const on = o.value === value
          return (
            <button
              key={String(o.value)}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              aria-label={o.aria}
              className="wl-choice"
              onClick={() => onChange(o.value)}
            >
              {Icon && <Icon size={18} aria-hidden="true" />}
              <span>{o.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function ProfileStep({ initialName, onBack, onDone, focusTitle }: { initialName: string; onBack: () => void; onDone: () => void; focusTitle: boolean }) {
  const profile = useApp((s) => s.profile)
  const titleRef = useRef<HTMLHeadingElement>(null)
  // arriving from the hero: the pressed button is gone, so focus (and the screen reader) go to the heading
  useEffect(() => {
    if (focusTitle) titleRef.current?.focus({ preventScroll: true })
  }, [focusTitle])
  const [name, setName] = useState(initialName)
  const [q, setQ] = useState<QuickProfile>(() => quickProfileDefaults(profile))
  const set = <K extends keyof QuickProfile>(k: K) => (v: QuickProfile[K]) => setQ((p) => ({ ...p, [k]: v }))

  const skip = () => {
    ensureDefaultPlan()
    finishOnboarding(name)
    onDone()
  }
  const save = () => {
    completeQuickProfile(q, name)
    onDone()
  }

  return (
    <main className="screen screen--full wl-screen wl-screen--profile">
      <div className="wl-top">
        <button type="button" className="wl-link wl-link--back" onClick={onBack}>
          <ArrowLeft size={18} aria-hidden="true" /> Atrás
        </button>
        <button type="button" className="wl-link wl-link--skip" aria-label="Saltar por ahora" onClick={skip}>
          Saltar
        </button>
      </div>

      <div className="wl-profile">
        <header className="wl-head wl-in" style={{ ['--i' as string]: 0 }}>
          <h1 ref={titleRef} className="wl-head__title" tabIndex={-1}>
            Tu perfil
          </h1>
          <p className="wl-head__sub">Elige y listo. Te armo el plan al instante; puedes cambiarlo cuando quieras.</p>
        </header>

        <div className="wl-in" style={{ ['--i' as string]: 1 }}>
          <label htmlFor="wl-name" className="wl-group__label">
            Tu nombre <span className="wl-opt">(opcional)</span>
          </label>
          <input
            id="wl-name"
            className="input wl-input"
            value={name}
            maxLength={40}
            autoComplete="given-name"
            enterKeyHint="done"
            placeholder="¿Cómo te llamamos?"
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="wl-in" style={{ ['--i' as string]: 2 }}>
          <ChoiceGroup label="Objetivo" options={GOALS} value={q.goal} onChange={set('goal')} className="wl-choices--2" />
        </div>
        <div className="wl-in" style={{ ['--i' as string]: 3 }}>
          <ChoiceGroup
            label="Días por semana"
            options={DAYS.map((d) => ({ value: d, label: String(d), aria: `${d} días` }))}
            value={q.daysPerWeek}
            onChange={set('daysPerWeek')}
            className="wl-choices--days"
          />
        </div>
        <div className="wl-in" style={{ ['--i' as string]: 4 }}>
          <ChoiceGroup label="Dónde entrenas" options={PLACES} value={q.equipment} onChange={set('equipment')} className="wl-choices--3" />
        </div>
      </div>

      <div className="wl-footer">
        <p className="wl-footer__plan" aria-live="polite">
          <Sparkles size={14} aria-hidden="true" />
          {describePlan(toPlanInput(q, profile.level))}
        </p>
        <Button variant="primary" size="xl" block onClick={save} iconRight={<ArrowRight size={22} aria-hidden="true" />}>
          Continuar
        </Button>
      </div>
    </main>
  )
}

/* ------------------------------------------------------------------ screen */

export default function WelcomeScreen() {
  const [, navigate] = useLocation()
  const auth = useAuth()
  const [step, setStep] = useState<Step>('hero')
  const [checking, setChecking] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const restoring = useRef(false)
  /** Focus follows step changes (never on the very first mount). */
  const stepped = useRef(false)
  const heroTitleRef = useRef<HTMLHeadingElement>(null)
  const go = (next: Step) => {
    stepped.current = true
    setStep(next)
  }
  useEffect(() => {
    if (step === 'hero' && stepped.current) heroTitleRef.current?.focus({ preventScroll: true })
  }, [step])

  const goHome = () => navigate('/', { replace: true })
  const googleName = firstName(auth.user?.name)

  /** After a Google sign-in: wait for the cloud copy; restore → Home, nothing there → "Tu perfil". */
  const restoreFromCloud = async (since: number) => {
    if (restoring.current) return
    restoring.current = true
    setChecking(true)
    const found = await waitForRemoteData({
      isSyncing: () => useAuthStore.getState().syncing,
      lastSyncAt: () => useAuthStore.getState().lastSyncAt,
      since,
    })
    setChecking(false)
    restoring.current = false
    if (found) {
      ensureDefaultPlan() // no-op when the cloud already brought a plan
      finishOnboarding(useApp.getState().profile.name || firstName(useAuthStore.getState().user?.name))
      toast.success('Datos recuperados')
      goHome()
    } else {
      go('profile')
    }
  }

  // Back from a redirect sign-in (iOS PWA / blocked popup): the session is already there.
  const signedIn = auth.status === 'signed_in'
  useEffect(() => {
    if (signedIn && step === 'hero') void restoreFromCloud(Date.now())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn])

  const google = async () => {
    setNote(null)
    const since = Date.now()
    const ok = await auth.signIn()
    if (!ok) {
      if (!useAuthStore.getState().error) setNote('No se completó el inicio de sesión.')
      return
    }
    await restoreFromCloud(since)
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const res = parseImportText(await file.text(), useApp.getState().settings)
      if (!res.ok) {
        setNote(res.error)
        return
      }
      useApp.getState().importData(res.data, 'replace')
      ensureDefaultPlan()
      useApp.getState().updateProfile({ onboarded: true })
      toast.success('Copia restaurada')
      goHome()
    } catch {
      setNote('No pude abrir el archivo.')
    }
  }

  if (step === 'profile') {
    return <ProfileStep initialName={googleName} onBack={() => go('hero')} onDone={goHome} focusTitle={stepped.current} />
  }

  const cloud = auth.cloudEnabled
  const error = auth.error ?? note

  return (
    <main className="screen screen--full wl-screen">
      <div className="wl-hero">
        <div className="wl-brand wl-in" style={{ ['--i' as string]: 0 }} aria-hidden="true">
          <span className="wl-brand__glow" />
          <img src="/favicon.svg" alt="" width={84} height={84} className="wl-brand__img" />
        </div>
        <h1 ref={heroTitleRef} className="wl-title wl-in" tabIndex={-1} style={{ ['--i' as string]: 1 }}>
          Entrena <span className="wl-title__accent">sin pensar.</span>
        </h1>
        <p className="wl-sub wl-in" style={{ ['--i' as string]: 2 }}>
          Dile qué quieres entrenar y te arma la rutina. Dicta tus series y el descanso arranca solo.
        </p>
        <div className="wl-in" style={{ ['--i' as string]: 3 }}>
          <VoiceDemo />
        </div>
      </div>

      <div className="wl-actions wl-in" style={{ ['--i' as string]: 4 }}>
        {checking ? (
          <div className="wl-checking" role="status">
            <Spinner />
            <span>Buscando tus datos…</span>
          </div>
        ) : cloud ? (
          <>
            <Button
              variant="primary"
              size="xl"
              block
              disabled={auth.signingIn || auth.status === 'unknown'}
              onPointerEnter={auth.prefetch}
              onFocus={auth.prefetch}
              onClick={google}
              icon={auth.signingIn ? <Spinner /> : <GoogleMark />}
            >
              Continuar con Google
            </Button>
            <Button variant="glass" size="lg" block onClick={() => go('profile')}>
              Empezar sin cuenta
            </Button>
          </>
        ) : (
          <Button
            variant="primary"
            size="xl"
            block
            aria-label="Empezar sin cuenta"
            onClick={() => go('profile')}
            iconRight={<ArrowRight size={22} aria-hidden="true" />}
          >
            Empezar
          </Button>
        )}
        {error && !checking && (
          <p className="wl-error" role="alert">
            <CircleAlert size={15} aria-hidden="true" />
            {error}
          </p>
        )}
        {!checking && (
          <p className="wl-restore">
            ¿Ya tienes una copia?{' '}
            <button type="button" className="wl-link wl-link--inline" onClick={() => fileRef.current?.click()}>
              Restaurar
            </button>
          </p>
        )}
        <p className="wl-privacy">
          <Lock size={12} aria-hidden="true" /> {cloud ? 'Sin cuenta, tus datos se quedan en tu teléfono' : 'Tus datos se guardan en tu teléfono'}
        </p>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        aria-label="Elegir archivo de copia"
        onChange={(e) => {
          void onFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </main>
  )
}
