import { beforeEach, describe, expect, it } from 'vitest'
import { useApp } from '@/store/app'
import {
  completeQuickProfile,
  ensureDefaultPlan,
  finishOnboarding,
  firstName,
  hasUserData,
  quickProfileDefaults,
  toPlanInput,
  waitForRemoteData,
} from './welcomeLogic'

beforeEach(() => {
  useApp.getState().resetAll()
})

describe('welcomeLogic', () => {
  it('ensureDefaultPlan creates a 3-day gym beginner plan with routines', () => {
    expect(hasUserData()).toBe(false)
    ensureDefaultPlan()
    const s = useApp.getState()
    expect(s.plan?.goal).toBe('muscle')
    expect(s.plan?.daysPerWeek).toBe(3)
    expect(s.plan?.routineIds.length).toBeGreaterThan(0)
    expect(s.routines.length).toBe(s.plan?.routineIds.length)
    expect(s.profile.level).toBe('beginner')
    expect(hasUserData()).toBe(true)
  })

  it('ensureDefaultPlan keeps an existing plan', () => {
    ensureDefaultPlan()
    const before = useApp.getState().plan
    ensureDefaultPlan()
    expect(useApp.getState().plan).toBe(before)
  })

  it('finishOnboarding stores a trimmed name, or none', () => {
    finishOnboarding('  Ana  ')
    expect(useApp.getState().profile).toMatchObject({ onboarded: true, name: 'Ana' })
    useApp.getState().resetAll()
    finishOnboarding('   ')
    expect(useApp.getState().profile.name).toBeUndefined()
    expect(useApp.getState().profile.onboarded).toBe(true)
  })

  it('waitForRemoteData resolves false when the sync ends empty', async () => {
    const r = await waitForRemoteData({ isSyncing: () => false, lastSyncAt: () => 10, since: 5, timeoutMs: 3000, intervalMs: 50 })
    expect(r).toBe(false)
  })

  it('waitForRemoteData resolves true when data arrives', async () => {
    setTimeout(() => ensureDefaultPlan(), 100)
    const r = await waitForRemoteData({ isSyncing: () => true, lastSyncAt: () => null, since: 5, timeoutMs: 3000, intervalMs: 50 })
    expect(r).toBe(true)
  })

  it('quickProfileDefaults preselects muscle · 3 days · gym, keeping known answers', () => {
    expect(quickProfileDefaults({})).toEqual({ goal: 'muscle', daysPerWeek: 3, equipment: 'gym' })
    expect(quickProfileDefaults({ goal: 'strength', daysPerWeek: 9, equipment: 'bodyweight' })).toEqual({
      goal: 'strength',
      daysPerWeek: 6,
      equipment: 'bodyweight',
    })
  })

  it('toPlanInput keeps the profile level or defaults to beginner', () => {
    const q = { goal: 'fat_loss', daysPerWeek: 4, equipment: 'home_dumbbells' } as const
    expect(toPlanInput(q, undefined)).toEqual({ ...q, level: 'beginner' })
    expect(toPlanInput(q, 'advanced').level).toBe('advanced')
  })

  it('completeQuickProfile saves the plan, the answers and finishes onboarding', () => {
    completeQuickProfile({ goal: 'strength', daysPerWeek: 4, equipment: 'bodyweight' }, ' Leo ')
    const s = useApp.getState()
    expect(s.plan?.goal).toBe('strength')
    expect(s.plan?.daysPerWeek).toBe(4)
    expect(s.routines.length).toBe(s.plan?.routineIds.length)
    expect(s.profile).toMatchObject({ onboarded: true, name: 'Leo', goal: 'strength', daysPerWeek: 4, equipment: 'bodyweight', level: 'beginner' })
  })

  it('firstName takes the first word of a display name', () => {
    expect(firstName('  Ana María López ')).toBe('Ana')
    expect(firstName(null)).toBe('')
    expect(firstName('')).toBe('')
  })
})
