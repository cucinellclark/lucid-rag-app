// Client for the backend's Server-Sent-Events search stream.
// We POST a query and receive `hit` events (result cards) followed by
// `highlight` events (passage offsets) as the highlighting agent finishes each.

export interface ChunkHit {
  id: string // unique chunk id, e.g. "<hash>:<chunk_index>"
  chunk_index: number
  text: string
  score: number
}

export interface PaperHit {
  hash: string
  title: string
  authors: string
  year: string
  doi: string
  doi_url: string
  citation: string
  score: number // the paper's best passage score
  chunks: ChunkHit[]
}

export interface HighlightSpan {
  start: number
  end: number
}

export interface CorpusStats {
  papers: number
  chunks: number
}

// Corpus size for the header. Returns null if the backend is unreachable or the
// table isn't ready (500) — the UI simply renders nothing in that case.
export async function fetchStats(signal?: AbortSignal): Promise<CorpusStats | null> {
  try {
    const res = await fetch('/api/stats', { signal })
    if (!res.ok) return null
    return (await res.json()) as CorpusStats
  } catch {
    return null
  }
}

export interface SearchHandlers {
  onHit: (hit: PaperHit) => void
  onHighlight: (chunkId: string, spans: HighlightSpan[]) => void
  onDone: (count: number) => void
  onError: (message: string) => void
  signal?: AbortSignal
}

function parseEvent(block: string): { event: string; data: unknown } | null {
  let event = 'message'
  const dataLines: string[] = []
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
  }
  if (dataLines.length === 0) return null
  try {
    return { event, data: JSON.parse(dataLines.join('\n')) }
  } catch {
    return null
  }
}

export async function searchStream(query: string, h: SearchHandlers): Promise<void> {
  let res: Response
  try {
    res = await fetch('/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
      signal: h.signal,
    })
  } catch (e) {
    if ((e as Error).name !== 'AbortError') h.onError('Could not reach the server.')
    return
  }

  if (!res.ok || !res.body) {
    // Retrieval/config failures come back as a JSON 500 with a `detail` message.
    let detail = `Server error (${res.status}).`
    try {
      const body = await res.json()
      if (body?.detail) detail = String(body.detail)
    } catch {
      // non-JSON body; keep the generic message
    }
    h.onError(detail)
    return
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      let sep: number
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, sep)
        buffer = buffer.slice(sep + 2)
        const parsed = parseEvent(block)
        if (!parsed) continue
        switch (parsed.event) {
          case 'hit':
            h.onHit(parsed.data as PaperHit)
            break
          case 'highlight': {
            const d = parsed.data as { id: string; spans: HighlightSpan[] }
            h.onHighlight(d.id, d.spans)
            break
          }
          case 'done':
            h.onDone((parsed.data as { count: number }).count)
            break
          case 'error':
            h.onError((parsed.data as { message: string }).message)
            break
        }
      }
    }
  } catch (e) {
    if ((e as Error).name !== 'AbortError') h.onError('Connection interrupted.')
  }
}
