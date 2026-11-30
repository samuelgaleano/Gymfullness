import { describe, expect, it } from 'vitest'
import { defaultSettings, THEME_MIRROR_KEY, useApp } from './app'

describe('theme default + persist migration', () => {
  const opts = () => useApp.persist.getOptions()
  it('new users start in the light theme', () => {
    expect(defaultSettings().theme).toBe('light')
  })
  it('v1 -> v2 converts the legacy stored "auto" to "light" once', () => {
    const out = opts().migrate!({ settings: { theme: 'auto', unit: 'lb' } }, 1) as { settings: { theme: string; unit: string } }
    expect(out.settings.theme).toBe('light')
    expect(out.settings.unit).toBe('lb')
  })
  it('keeps an explicit dark choice and does not touch v2 data', () => {
    expect((opts().migrate!({ settings: { theme: 'dark' } }, 1) as { settings: { theme: string } }).settings.theme).toBe('dark')
    expect((opts().migrate!({ settings: { theme: 'auto' } }, 2) as { settings: { theme: string } }).settings.theme).toBe('auto')
  })
  it('the migration bumps settings.updatedAt so it beats a stale cloud copy', () => {
    const out = opts().migrate!({ settings: { theme: 'auto', updatedAt: 5 } }, 1) as { settings: { updatedAt: number } }
    expect(out.settings.updatedAt).toBeGreaterThan(5)
  })
  it('mirrors the theme into a synchronous key for theme-init.js (only once hydrated)', () => {
    localStorage.removeItem(THEME_MIRROR_KEY)
    useApp.setState({ hydrated: false })
    useApp.getState().updateSettings({ theme: 'dark' })
    expect(localStorage.getItem(THEME_MIRROR_KEY)).toBeNull()
    useApp.setState({ hydrated: true })
    expect(localStorage.getItem(THEME_MIRROR_KEY)).toBe('dark')
    useApp.getState().updateSettings({ theme: 'auto' })
    expect(localStorage.getItem(THEME_MIRROR_KEY)).toBe('auto')
  })
})
