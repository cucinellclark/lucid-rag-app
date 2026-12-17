/** The `view` references chat tools return, as built in lucid_rag/app/chat_tools.py. */

import type { Source } from '@/lib/api'

/** The mark a chart opens on (ChartFocus in chat_tools.py): set by the tool
 * from the data, never by the model. */
export interface ChartFocus {
  dataset_id?: string | null
  dose?: string | null
  week?: number | null
  phase?: string | null
}

export interface GeneViewRef {
  kind: 'gene'
  gene: string
  datasets: string[]
  focus?: ChartFocus | null
}

export interface PathwayViewRef {
  kind: 'pathway'
  term: string
  /** The stored library name, e.g. MSigDB_Hallmark_2020. */
  library: string
  datasets: string[]
  focus?: ChartFocus | null
}

export interface ScrnaGeneViewRef {
  kind: 'scrna_gene'
  gene: string
  focus?: ChartFocus | null
}

export interface ScrnaPathwayViewRef {
  kind: 'scrna_pathway'
  /** The stored gene-set id, e.g. HALLMARK_P53_PATHWAY. */
  pathway: string
  collection: string
  focus?: ChartFocus | null
}

export interface MutationsViewRef {
  kind: 'mutations'
  /** The experiment asked about, or null for all four. The chart shows all four. */
  experiment: number | null
}

export interface ExperimentViewRef {
  kind: 'experiment'
  slug: string
  page?: string | null
}

export interface HypothesisViewRef {
  kind: 'hypothesis'
  id: string
}

/** A RAGStack source plus its passage number `n`, as cited in the answer. */
export type NumberedSource = Source & { n: number }

export interface SourcesViewRef {
  kind: 'sources'
  sources: NumberedSource[]
}

export interface FileItem {
  /** Path in the Globus collection; for a plate, its measurement folder. */
  path: string
  size: number
  type: string
  title?: string | null
  measured_at?: string | null
}

export interface FilesViewRef {
  kind: 'files'
  /** The first matches (FILES_FOR_CARD in chat_tools.py); `total` counts all. */
  items: FileItem[]
  total: number
  /** The deepest folder holding every match, or "" if they share none. */
  folder: string
  indexed_at?: string | null
}

export type ViewRef =
  | GeneViewRef
  | PathwayViewRef
  | ScrnaGeneViewRef
  | ScrnaPathwayViewRef
  | MutationsViewRef
  | ExperimentViewRef
  | HypothesisViewRef
  | SourcesViewRef
  | FilesViewRef

/** The `view` of a tool output, if it has one. */
export function viewOf(output: unknown): { kind: string } | null {
  if (output && typeof output === 'object' && 'view' in output) {
    const view = (output as { view: unknown }).view
    if (view && typeof view === 'object' && typeof (view as { kind?: unknown }).kind === 'string')
      return view as { kind: string }
  }
  return null
}
