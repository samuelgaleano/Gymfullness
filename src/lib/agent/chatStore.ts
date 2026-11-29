/**
 * The assistant conversation (a tiny zustand store with no agent code), so screens like Home can show / extend it
 * without loading the agent chunk (tools, router, composer).
 */
import { create } from 'zustand'
import type { AgentResult, PendingAction } from './types'

export interface ChatMessage {
  id: number
  role: 'user' | 'assistant'
  text: string
  at: number
  source?: AgentResult['source']
  tools?: AgentResult['tools']
}

export interface AssistantState {
  messages: ChatMessage[]
  busy: boolean
  /** Short live status while busy ("Pensando…", "Registrando serie…"). */
  status: string | null
  pending: PendingAction[]
}

export const useAssistantStore = create<AssistantState>(() => ({ messages: [], busy: false, status: null, pending: [] }))
