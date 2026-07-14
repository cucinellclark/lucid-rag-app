const RAG_API_KEY = 'lucid_4379bfe4a284622d7bb73002801c1cc5972d1cc3'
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
    const res = await fetch('/v1/stats/stores', {
      headers: { 'X-API-Key': RAG_API_KEY },
      signal,
    })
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
      'X-API-Key': RAG_API_KEY,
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

export async function fetchDocumentsCatalog(signal?: AbortSignal): Promise<DocumentsCatalog> {
  const res = await fetch('/api/documents', { signal })
  if (!res.ok) {
    throw new Error(`Failed to fetch documents catalog (${res.status})`)
  }
  return (await res.json()) as DocumentsCatalog
}
