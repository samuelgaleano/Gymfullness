import { Link, useLocation } from 'wouter'
import { canNavigate } from './navGuard'
import { Home, ListChecks, Sparkles, TrendingUp, User } from 'lucide-react'
import { openAssistant } from '@/screens/assistant/assistantStore'

const TABS_LEFT = [
  { href: '/', label: 'Hoy', Icon: Home, match: (p: string) => p === '/' },
  { href: '/routines', label: 'Rutinas', Icon: ListChecks, match: (p: string) => p.startsWith('/routines') || p.startsWith('/exercises') },
]
const TABS_RIGHT = [
  { href: '/progress', label: 'Progreso', Icon: TrendingUp, match: (p: string) => p.startsWith('/progress') || p.startsWith('/history') },
  { href: '/profile', label: 'Perfil', Icon: User, match: (p: string) => p.startsWith('/profile') },
]

type Tab = (typeof TABS_LEFT)[number]

export function TabBar() {
  const [path] = useLocation()
  const link = ({ href, label, Icon, match }: Tab) => (
        <Link
          key={href}
          href={href}
          className="tabbar__item"
          aria-current={match(path) ? 'page' : undefined}
          onClick={(e) => {
            if (!canNavigate(href)) e.preventDefault()
          }}
        >
          <Icon size={22} strokeWidth={2.2} />
          <span>{label}</span>
        </Link>
  )
  // slot of the current tab (the assistant button sits in the middle, slot 2)
  const slots = [...TABS_LEFT, null, ...TABS_RIGHT]
  const current = slots.findIndex((t) => t?.match(path))
  return (
    <nav className="tabbar glass" aria-label="Navegación principal">
      <span
        className="tabbar__pill"
        aria-hidden="true"
        data-hidden={current < 0}
        style={{ '--tab-i': Math.max(0, current), '--tab-n': slots.length } as React.CSSProperties}
      />
      {TABS_LEFT.map(link)}
      <button type="button" className="tabbar__item tabbar__item--assistant" aria-label="Abrir asistente" onClick={() => openAssistant()}>
        <Sparkles size={22} strokeWidth={2.2} />
        <span>Asistente</span>
      </button>
      {TABS_RIGHT.map(link)}
    </nav>
  )
}
