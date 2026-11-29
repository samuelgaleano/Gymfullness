import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { clearAssistant, useAssistantStore } from '@/lib/agent'
import { useAssistantUi } from '@/screens/assistant/assistantStore'
import { AUTO_CONFIRM_MS, useVoice, type VoiceOptions } from './useVoice'

function setup(over: Partial<VoiceOptions> = {}) {
  const opts: VoiceOptions = {
    lang: 'es-ES',
    haptics: false,
    unit: 'kg',
    getContext: () => ({ lastWeight: 80, lastReps: 10, unit: 'kg', kind: 'weight_reps' }),
    onSet: vi.fn(),
    onEdit: vi.fn(),
    onCommand: vi.fn(),
    onUnknown: vi.fn(),
    onError: vi.fn(),
    ...over,
  }
  const hook = renderHook(() => useVoice(opts))
  return { opts, ...hook }
}

describe('useVoice (text entry)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('shows a pending set and auto-confirms after 1.2 s', () => {
    const { result, opts } = setup()
    act(() => result.current.submitText('80 x 10'))
    expect(result.current.pending?.label).toBe('80 kg × 10')
    expect(opts.onSet).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(AUTO_CONFIRM_MS + 10))
    expect(opts.onSet).toHaveBeenCalledTimes(1)
    expect(result.current.pending).toBeNull()
  })

  it('cancel stops the auto-commit', () => {
    const { result, opts } = setup()
    act(() => result.current.submitText('85 por 8'))
    act(() => result.current.cancel())
    act(() => void vi.advanceTimersByTime(3000))
    expect(opts.onSet).not.toHaveBeenCalled()
    expect(result.current.pending).toBeNull()
  })

  it('edit hands the values back without logging', () => {
    const { result, opts } = setup()
    act(() => result.current.submitText('85 por 8'))
    act(() => result.current.edit())
    act(() => void vi.advanceTimersByTime(3000))
    expect(opts.onEdit).toHaveBeenCalledTimes(1)
    expect(opts.onSet).not.toHaveBeenCalled()
  })

  it('a new utterance commits the previous pending set first', () => {
    const { result, opts } = setup()
    act(() => result.current.submitText('80 x 10'))
    act(() => result.current.submitText('82.5 x 8'))
    expect(opts.onSet).toHaveBeenCalledTimes(1)
    expect(result.current.pending?.label).toBe('82,5 kg × 8')
  })

  it('runs commands immediately and reports unknown input when forwarding is off', () => {
    const { result, opts } = setup({ forwardUnknown: false })
    act(() => result.current.submitText('siguiente'))
    expect(opts.onCommand).toHaveBeenCalledTimes(1)
    expect(result.current.pending).toBeNull()
    act(() => result.current.submitText('blablabla xyz'))
    expect(opts.onUnknown).toHaveBeenCalledTimes(1)
  })

  it('"hice 8 repeticiones con 70 kilos" is a set (local parser, no network)', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const { result, opts } = setup()
    act(() => result.current.submitText('hice 8 repeticiones con 70 kilos'))
    expect(result.current.pending?.label).toBe('70 kg × 8')
    expect(result.current.pending?.auto).toBe(true)
    act(() => void vi.advanceTimersByTime(AUTO_CONFIRM_MS + 10))
    expect(opts.onSet).toHaveBeenCalledWith(expect.objectContaining({ weight: 70, reps: 8 }))
    expect(result.current.reply).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('ignores blank text', () => {
    const { result, opts } = setup()
    act(() => result.current.submitText('   '))
    expect(result.current.pending).toBeNull()
    expect(opts.onUnknown).not.toHaveBeenCalled()
  })
})

describe('useVoice forwards anything else to the assistant', () => {
  beforeEach(() => {
    clearAssistant()
    useAssistantUi.setState({ useAI: false, voiceReplies: false })
  })
  afterEach(() => clearAssistant())

  it('a question gets a compact answer in the dock (and lands in the conversation)', async () => {
    const { result, opts } = setup()
    act(() => result.current.submitText('¿cómo respiro en la sentadilla?'))
    expect(result.current.reply?.busy).toBe(true)
    await waitFor(() => expect(result.current.reply?.busy).toBe(false))
    expect(result.current.reply?.text.length).toBeGreaterThan(10)
    expect(result.current.reply?.question).toBe('¿cómo respiro en la sentadilla?')
    expect(opts.onUnknown).not.toHaveBeenCalled()
    expect(opts.onSet).not.toHaveBeenCalled()
    expect(useAssistantStore.getState().messages.map((m) => m.role)).toEqual(['user', 'assistant'])
    act(() => result.current.dismissReply())
    expect(result.current.reply).toBeNull()
  })

  it('a new utterance replaces the answer; a set never waits for the assistant', async () => {
    const { result, opts } = setup()
    act(() => result.current.submitText('¿cómo respiro?'))
    await waitFor(() => expect(result.current.reply?.busy).toBe(false))
    act(() => result.current.submitText('8 con 70'))
    expect(result.current.pending?.label).toBe('70 kg × 8')
    expect(opts.onUnknown).not.toHaveBeenCalled()
  })

  it('a busy assistant falls back to onUnknown', async () => {
    useAssistantStore.setState({ busy: true })
    const { result, opts } = setup()
    act(() => result.current.submitText('cuéntame un chiste'))
    await waitFor(() => expect(opts.onUnknown).toHaveBeenCalledWith('cuéntame un chiste'))
    expect(result.current.reply).toBeNull()
    useAssistantStore.setState({ busy: false })
  })
})
