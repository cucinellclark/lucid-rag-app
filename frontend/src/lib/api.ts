const LLM_MODEL = 'RedHatAI/Llama-4-Scout-17B-16E-Instruct-FP8-dynamic'

export interface HighlightSpan {
  start: number
  end: number
}

export interface Source {
  doc_id: string
  chunk_id: string
  content: string
  score: number
  metadata: {
    title?: string
    authors?: string
    year?: string
    doi?: string
    doi_url?: string
    citation?: string
    chunk_index?: number
    [key: string]: unknown
  }
}

export interface StoreCount {
  backend: string
  available: boolean
  count: number | null
}

export interface StoreStats {
  tenants: string[]
  vector: StoreCount
  text: StoreCount
  graph: StoreCount
}

export async function fetchStats(signal?: AbortSignal): Promise<StoreStats | null> {
  try {
    const res = await fetch('/v1/stats/stores', { signal })
    if (!res.ok) return null
    return (await res.json()) as StoreStats
  } catch {
    return null
  }
}

// Retrieval only — the RAGStack API's own /v1/query generation is a placeholder
// when it has no LLM configured, so we retrieve sources here and generate the
// answer ourselves via the LLM gateway (see generateAnswer below).
export async function retrieveSources(
  query: string,
  topK: number = 10,
  signal?: AbortSignal,
): Promise<Source[]> {
  const res = await fetch('/v1/retrieve', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, top_k: topK }),
    signal,
  })

  if (!res.ok) {
    let detail = `Server error (${res.status}).`
    try {
      const body = await res.json()
      if (body?.detail) detail = String(body.detail)
    } catch { /* non-JSON body */ }
    throw new Error(detail)
  }

  const data = (await res.json()) as { sources: Source[] }
  return data.sources
}

function buildRagMessages(query: string, sources: Source[]) {
  const context = sources
    .map((s, i) => {
      const citation = s.metadata.citation || s.metadata.title || s.doc_id
      return `[${i + 1}] ${citation}\n${s.content}`
    })
    .join('\n\n')

  return [
    {
      role: 'system',
      content:
        'You are a scientific research assistant answering questions about the ' +
        'low-dose radiation literature using only the provided source passages. ' +
        'Cite sources inline using their bracketed number, e.g. [1]. ' +
        "If the passages don't contain enough information to answer, say so plainly.",
    },
    {
      role: 'user',
      content: `Question: ${query}\n\nSources:\n${context}\n\nAnswer the question using only the sources above, citing them by number.`,
    },
  ]
}

// Streams the generated answer token-by-token from the LLM gateway, given the
// retrieved sources as grounding context.
export async function generateAnswerStream(
  query: string,
  sources: Source[],
  onToken: (token: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch('/llm-api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer EMPTY',
    },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages: buildRagMessages(query, sources),
      temperature: 0.2,
      max_tokens: 700,
      stream: true,
    }),
    signal,
  })

  if (!res.ok || !res.body) {
    let detail = `LLM gateway error (${res.status}).`
    try {
      const body = await res.json()
      if (body?.detail) detail = String(body.detail)
    } catch { /* non-JSON body */ }
    throw new Error(detail)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let sep: number
    while ((sep = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, sep).trim()
      buffer = buffer.slice(sep + 1)
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (payload === '[DONE]') return
      try {
        const parsed = JSON.parse(payload)
        const token = parsed?.choices?.[0]?.delta?.content
        if (token) onToken(token)
      } catch {
        // ignore malformed chunks
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Gene Explorer API
// ---------------------------------------------------------------------------
export interface ExpressionStudy {
  study_id: string
  name: string
  cell_type: string | null
  description: string | null
  datasets: ExpressionDataset[]
}

export interface ExpressionDataset {
  dataset_id: string
  name: string
  description: string | null
}

export interface ExpressionRow {
  gene: string
  baseMean: number | null
  log2FoldChange: number | null
  lfcSE: number | null
  stat: number | null
  pvalue: number | null
  padj: number | null
  condition: string | null
  dose: string | null
  week: number | null
}

export interface ExpressionResult {
  gene: string
  dataset_id: string
  rows: ExpressionRow[]
  x_axis: string
  grouping: string | null
}

export async function fetchExpressionStudies(
  signal?: AbortSignal,
): Promise<{ studies: ExpressionStudy[] }> {
  const res = await fetch('/api/expression/studies', { signal })
  if (!res.ok) throw new Error(`Failed to fetch studies (${res.status})`)
  return await res.json()
}

export async function searchGenes(
  query: string,
  limit: number = 20,
  signal?: AbortSignal,
): Promise<{ genes: string[] }> {
  const res = await fetch(
    `/api/expression/genes?q=${encodeURIComponent(query)}&limit=${limit}`,
    { signal },
  )
  if (!res.ok) throw new Error(`Gene search failed (${res.status})`)
  return await res.json()
}

export interface StudyExpressionResult {
  study_id: string
  study_name: string
  cell_type: string | null
  dataset_id: string
  gene: string
  rows: ExpressionRow[]
  x_axis: string
  grouping: string | null
}

export interface AllStudiesExpressionResponse {
  gene: string
  results: StudyExpressionResult[]
}

export async function fetchGeneAllStudies(
  gene: string,
  signal?: AbortSignal,
): Promise<AllStudiesExpressionResponse> {
  const res = await fetch(
    `/api/expression/gene/${encodeURIComponent(gene)}`,
    { signal },
  )
  if (!res.ok) {
    let detail = `Failed to fetch expression data (${res.status})`
    try {
      const body = await res.json()
      if (body?.detail) detail = String(body.detail)
    } catch { /* ignore */ }
    throw new Error(detail)
  }
  return await res.json()
}

export interface PathwayRow {
  dose: string
  week: number
  nes: number | null
  fdr: number | null
}

export interface PathwayStudyResult {
  study_name: string
  cell_type: string | null
  dataset_id: string
  x_axis: string
  grouping: string
  rows: PathwayRow[]
}

export interface AllStudiesPathwayResponse {
  library: string
  term: string
  results: PathwayStudyResult[]
}

export async function searchPathways(
  library: string,
  query: string,
  limit: number = 50,
  signal?: AbortSignal,
): Promise<{ library: string; terms: string[]; total: number }> {
  const params = new URLSearchParams({
    library,
    q: query,
    limit: String(limit),
  })
  const res = await fetch(`/api/expression/pathways?${params}`, { signal })
  if (!res.ok) throw new Error(`Pathway search failed (${res.status})`)
  return await res.json()
}

export async function fetchPathwayAllStudies(
  library: string,
  term: string,
  signal?: AbortSignal,
): Promise<AllStudiesPathwayResponse> {
  // Hallmark names contain slashes. Keep those as path separators so the
  // backend path converter receives the whole term.
  const path = encodeURIComponent(term).replace(/%2F/g, '/')
  const params = new URLSearchParams({ library })
  const res = await fetch(`/api/expression/pathway/${path}?${params}`, { signal })
  if (!res.ok) {
    let detail = `Failed to fetch pathway data (${res.status})`
    try {
      const body = await res.json()
      if (body?.detail) detail = String(body.detail)
    } catch { /* ignore */ }
    throw new Error(detail)
  }
  return await res.json()
}

export async function fetchExpressionData(
  datasetId: string,
  gene: string,
  signal?: AbortSignal,
): Promise<ExpressionResult> {
  const res = await fetch(
    `/api/expression/data/${encodeURIComponent(datasetId)}/${encodeURIComponent(gene)}`,
    { signal },
  )
  if (!res.ok) {
    let detail = `Failed to fetch expression data (${res.status})`
    try {
      const body = await res.json()
      if (body?.detail) detail = String(body.detail)
    } catch { /* ignore */ }
    throw new Error(detail)
  }
  return await res.json()
}

// Documents Catalog API
export interface Document {
  id: string
  title: string
  filename: string
  path: string
  originalPath?: string
  type: 'html' | 'pdf' | 'docx'
  downloadable: boolean
}

export interface Category {
  id: string
  name: string
  description: string
  documents: Document[]
}

export interface DocumentsCatalog {
  categories: Category[]
}

// ---------------------------------------------------------------------------
// RPE1 Experiment 4 single-cell API
// ---------------------------------------------------------------------------
export interface ScrnaGeneRow {
  phase: string
  dose: string
  avg_log2fc: number | null
  pct_ko: number | null
  pct_wt: number | null
  p_val_adj: number | null
}

export interface ScrnaAbsentContrast {
  dose: string
  phase: string
}

export interface ScrnaGeneResponse {
  gene: string
  rows: ScrnaGeneRow[]
  absent: ScrnaAbsentContrast[]
}

export async function searchScrnaGenes(
  query: string,
  limit: number = 20,
  signal?: AbortSignal,
): Promise<{ genes: string[] }> {
  const res = await fetch(
    `/api/scrna/genes?q=${encodeURIComponent(query)}&limit=${limit}`,
    { signal },
  )
  if (!res.ok) throw new Error(`Gene search failed (${res.status})`)
  return await res.json()
}

export async function fetchScrnaGene(
  gene: string,
  signal?: AbortSignal,
): Promise<ScrnaGeneResponse> {
  const res = await fetch(`/api/scrna/gene/${encodeURIComponent(gene)}`, { signal })
  if (!res.ok) {
    let detail = `Failed to fetch single-cell data (${res.status})`
    try {
      const body = await res.json()
      if (body?.detail) detail = String(body.detail)
    } catch { /* ignore */ }
    throw new Error(detail)
  }
  return await res.json()
}

export interface ScrnaPathwayTerm {
  pathway: string
  label: string
}

export interface ScrnaPathwayRow {
  dose: string
  phase: string
  nes: number | null
  padj: number | null
}

export interface ScrnaPathwayResponse {
  collection: string
  source: string
  pathway: string
  label: string
  rows: ScrnaPathwayRow[]
}

export async function searchScrnaPathways(
  collection: string,
  source: string,
  query: string,
  limit: number = 50,
  signal?: AbortSignal,
): Promise<{ collection: string; source: string; terms: ScrnaPathwayTerm[]; total: number }> {
  const params = new URLSearchParams({
    collection,
    source,
    q: query,
    limit: String(limit),
  })
  const res = await fetch(`/api/scrna/pathways?${params}`, { signal })
  if (!res.ok) throw new Error(`Pathway search failed (${res.status})`)
  return await res.json()
}

export async function fetchScrnaPathway(
  collection: string,
  pathway: string,
  source: string,
  signal?: AbortSignal,
): Promise<ScrnaPathwayResponse> {
  const path = encodeURIComponent(pathway).replace(/%2F/g, '/')
  const params = new URLSearchParams({ collection, source })
  const res = await fetch(`/api/scrna/pathway/${path}?${params}`, { signal })
  if (!res.ok) {
    let detail = `Failed to fetch pathway data (${res.status})`
    try {
      const body = await res.json()
      if (body?.detail) detail = String(body.detail)
    } catch { /* ignore */ }
    throw new Error(detail)
  }
  return await res.json()
}

// ---------------------------------------------------------------------------
// Four-experiment RPE1 DNA mutation counts
// ---------------------------------------------------------------------------
export interface MutationLibrary {
  experiment: number
  sample: string
  dose: string
  week: number
  replicate: string | null
  genotype: string
  nick_genotype: string
  contaminated: boolean
  n_controls: number
  n_snp: number
  n_indel: number
  n_large_indel: number
  n_bnd_final: number
  n_bnd_filtered: number
  median_vaf: number | null
  median_dp: number | null
}

export interface MissingLibrary {
  experiment: number
  sample: string
  dose: string
  week: number
  reason: string
}

export interface MutationsResponse {
  libraries: MutationLibrary[]
  missing: MissingLibrary[]
}

export async function fetchRpe1Mutations(signal?: AbortSignal): Promise<MutationsResponse> {
  const res = await fetch('/api/mutations/rpe1', { signal })
  if (!res.ok) {
    let detail = `Failed to fetch mutation counts (${res.status})`
    try {
      const body = await res.json()
      if (body?.detail) detail = String(body.detail)
    } catch { /* ignore */ }
    throw new Error(detail)
  }
  return await res.json()
}

// ---------------------------------------------------------------------------
// Cell Painting 53BP1 classification
// ---------------------------------------------------------------------------
export type CellPaintingLabel = 'pan-nuclear' | 'punctate' | 'unsure'

export interface CellPaintingSummary {
  total: number
  unlabeled: number
  by_label: {
    'pan-nuclear': number
    punctate: number
    unsure: number
  }
}

export interface CellPaintingQueue {
  cell_ids: string[]
  total: number
  labeled: number
  unlabeled: number
}

export interface CellPaintingNucleus {
  cell_id: string
  plate: string
  well_name: string
  dilution: string
  compound: string
  concentration: number
  label: CellPaintingLabel | null
}

export interface CellPaintingAnnotation {
  cell_id: string
  label: CellPaintingLabel
  updated_at: string
}

async function cellPaintingError(res: Response, fallback: string): Promise<never> {
  let detail = fallback
  try {
    const body = await res.json()
    if (body?.detail) detail = String(body.detail)
  } catch { /* non-JSON body */ }
  throw new Error(detail)
}

export async function fetchCellPaintingSummary(signal?: AbortSignal): Promise<CellPaintingSummary> {
  const res = await fetch('/api/cellpainting/summary', { signal })
  if (!res.ok) await cellPaintingError(res, `Failed to fetch Cell Painting summary (${res.status})`)
  return await res.json()
}

export async function fetchCellPaintingQueue(
  query: {
    dilution?: string
    compound?: string
    status?: string
    offset?: number
    limit?: number
    minH2ax?: number
  },
  signal?: AbortSignal,
): Promise<CellPaintingQueue> {
  const params = new URLSearchParams()
  if (query.dilution) params.set('dilution', query.dilution)
  if (query.compound) params.set('compound', query.compound)
  if (query.status) params.set('status', query.status)
  if (query.offset != null) params.set('offset', String(query.offset))
  if (query.limit != null) params.set('limit', String(query.limit))
  if (query.minH2ax != null) params.set('min_h2ax', String(query.minH2ax))
  const res = await fetch(`/api/cellpainting/queue?${params}`, { signal })
  if (!res.ok) await cellPaintingError(res, `Failed to fetch the nucleus queue (${res.status})`)
  return await res.json()
}

export async function fetchCellPaintingNucleus(
  cellId: string,
  signal?: AbortSignal,
): Promise<CellPaintingNucleus> {
  const res = await fetch(`/api/cellpainting/nuclei/${encodeURIComponent(cellId)}`, { signal })
  if (!res.ok) await cellPaintingError(res, `Failed to fetch nucleus (${res.status})`)
  return await res.json()
}

export function cellPaintingImageUrl(cellId: string, channel: 'h2ax' | '53bp1'): string {
  return `/api/cellpainting/nuclei/${encodeURIComponent(cellId)}/image?channel=${channel}`
}

export async function putCellPaintingAnnotation(
  cellId: string,
  label: CellPaintingLabel,
  signal?: AbortSignal,
): Promise<CellPaintingAnnotation> {
  const res = await fetch(`/api/cellpainting/nuclei/${encodeURIComponent(cellId)}/annotation`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ label }),
    signal,
  })
  if (!res.ok) await cellPaintingError(res, `Failed to save the label (${res.status})`)
  return await res.json()
}

export async function fetchDocumentsCatalog(signal?: AbortSignal): Promise<DocumentsCatalog> {
  const res = await fetch('/api/documents', { signal })
  if (!res.ok) {
    throw new Error(`Failed to fetch documents catalog (${res.status})`)
  }
  return (await res.json()) as DocumentsCatalog
}
