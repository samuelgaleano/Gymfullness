import { beforeEach, describe, expect, it } from 'vitest'
import { defaultSettings, useApp } from './app'
import { validateImport } from '@/screens/profile/importValidate'
import { mergeSettings } from '@/lib/sync'
import { resolveTone } from '@/lib/persona'
import { currentTone } from '@/lib/persona/runtime'

beforeEach(() => {
  useApp.getState().resetAll()
  useApp.setState({ settings: defaultSettings(), hydrated: true })
})

describe('Settings.coachTone', () => {
  it('is optional: the default settings carry no value and the tone resolves to friend', () => {
    expect(defaultSettings().coachTone).toBeUndefined()
    expect(currentTone()).toBe('friend')
  })

  it('updateSettings stores it and currentTone follows', () => {
    useApp.getState().updateSettings({ coachTone: 'neutral' })
    expect(useApp.getState().settings.coachTone).toBe('neutral')
    expect(currentTone()).toBe('neutral')
    useApp.getState().updateSettings({ coachTone: 'friend' })
    expect(currentTone()).toBe('friend')
  })

  it('survives export → replace-import', () => {
    useApp.getState().updateSettings({ coachTone: 'neutral' })
    const data = useApp.getState().exportData()
    expect(JSON.parse(JSON.stringify(data)).settings.coachTone).toBe('neutral')
    useApp.getState().resetAll()
    useApp.getState().importData(data, 'replace')
    expect(useApp.getState().settings.coachTone).toBe('neutral')
  })

  it('an old backup without the field imports cleanly and stays friend', () => {
    const { coachTone: _omit, ...old } = { ...defaultSettings(), coachTone: 'neutral' as const }
    void _omit
    const r = validateImport({ version: 1, settings: old }, defaultSettings())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.settings.coachTone).toBeUndefined()
    useApp.getState().importData(r.data, 'replace')
    expect(currentTone()).toBe('friend')
  })

  it('import validation keeps only the two valid values', () => {
    const ok = (v: unknown) => {
      const r = validateImport({ settings: { coachTone: v } }, defaultSettings())
      return r.ok ? r.data.settings.coachTone : 'FAILED'
    }
    expect(ok('neutral')).toBe('neutral')
    expect(ok('friend')).toBe('friend')
    expect(ok('Parcero')).toBeUndefined()
    expect(ok(1)).toBeUndefined()
    expect(ok({ x: 1 })).toBeUndefined()
    expect(ok(null)).toBeUndefined()
  })

  it('cloud merge: newer remote wins, an older remote never overrides; garbage still resolves to friend', () => {
    const local = { ...defaultSettings(), coachTone: 'neutral' as const, updatedAt: 100 }
    const newer = mergeSettings(local, { ...local, coachTone: 'friend', updatedAt: 200 })
    expect(newer.value.coachTone).toBe('friend')
    expect(newer.changed).toBe(true)
    const older = mergeSettings(local, { ...local, coachTone: 'friend', updatedAt: 50 })
    expect(older.value.coachTone).toBe('neutral')
    expect(older.changed).toBe(false)
    const junk = mergeSettings(local, { coachTone: 'loquillo', updatedAt: 300 })
    expect(resolveTone(junk.value.coachTone)).toBe('friend')
  })
})
