import { createContext, useContext, useEffect } from 'react'
import type { ChartMark } from '@/lib/chartMarks'

/** What one chat chart is showing, sent with the next question so the model
 * knows what the reader is looking at (docs/CHART_INTERACTION_PLAN.md, C).
 * Ids and names only: the server checks them and writes the sentence itself. */
export interface ChartState {
  kind: 'gene' | 'pathway' | 'scrna_gene' | 'scrna_pathway'
  gene?: string
  term?: string
  library?: string
  pathway?: string
  collection?: string
  dataset_id?: string | null
  mark?: ChartMark | null
}

export interface ChatChartApi {
  /** Send a question in the open conversation. */
  ask: (text: string) => void
  /** Record (or, with null, forget) a chart's current state under `key`. */
  report: (key: string, state: ChartState | null) => void
}

export const ChatChartContext = createContext<ChatChartApi | null>(null)

/** `${messageId}/${toolCallId}`: which chart a report is about. */
export const ChartKeyContext = createContext<string>('')

/** Keep the chat informed of this chart's state while it is on screen. */
export function useReportChart(state: ChartState | null): void {
  const api = useContext(ChatChartContext)
  const key = useContext(ChartKeyContext)
  const json = state ? JSON.stringify(state) : ''
  useEffect(() => {
    if (!api || !key) return
    api.report(key, json ? (JSON.parse(json) as ChartState) : null)
    return () => api.report(key, null)
  }, [api, key, json])
}

export function useChatAsk(): ((text: string) => void) | null {
  return useContext(ChatChartContext)?.ask ?? null
}
