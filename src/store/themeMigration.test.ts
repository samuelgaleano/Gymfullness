import { describe, expect, it } from 'vitest'
import { defaultSettings, useApp } from './app'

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
})
