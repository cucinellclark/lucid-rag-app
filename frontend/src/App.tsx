import { useEffect, useRef, useState } from 'react'

import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  type PromptInputMessage,
} from '@/components/ai-elements/prompt-input'
import { ResultCard } from '@/components/ResultCard'
import {
  fetchStats,
  searchStream,
  type CorpusStats,
  type HighlightSpan,
  type PaperHit,
} from '@/lib/api'

// Highlight spans arrive per passage; null = highlighting still in progress for that chunk.
type SpansByChunk = Record<string, HighlightSpan[] | null>

type Status = 'idle' | 'loading' | 'done' | 'error'

export default function App() {
  const [cards, setCards] = useState<PaperHit[]>([])
  const [spans, setSpans] = useState<SpansByChunk>({})
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [stats, setStats] = useState<CorpusStats | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const ac = new AbortController()
    fetchStats(ac.signal).then(setStats)
    return () => ac.abort()
  }, [])

  async function handleSubmit(message: PromptInputMessage) {
    const query = message.text.trim()
    if (!query) return

    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac

    setCards([])
    setSpans({})
    setError('')
    setStatus('loading')
    setActiveQuery(query)

    await searchStream(query, {
      signal: ac.signal,
      onHit: (hit) => {
        setCards((prev) => [...prev, hit])
        // Seed every passage as "in progress" until its highlight event arrives.
        setSpans((prev) => {
          const next = { ...prev }
          for (const c of hit.chunks) next[c.id] = null
          return next
        })
      },
      onHighlight: (chunkId, spans) =>
        setSpans((prev) => ({ ...prev, [chunkId]: spans })),
      onDone: () => setStatus((s) => (s === 'error' ? s : 'done')),
      onError: (msg) => {
        setError(msg)
        setStatus('error')
      },
    })
  }

  const submitStatus =
    status === 'loading' ? 'streaming' : status === 'error' ? 'error' : 'ready'

  return (
    <div className="mx-auto min-h-screen max-w-3xl px-4 py-10">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">LUCID Discovery Search</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Semantic retrieval across the low-dose radiation literature.
        </p>
        {stats && (
          <p className="mt-1 text-xs text-muted-foreground">
            {stats.papers.toLocaleString()} papers · {stats.chunks.toLocaleString()} passages
            indexed
          </p>
        )}
      </header>

      <PromptInput onSubmit={handleSubmit} className="mb-8">
        <PromptInputBody>
          <PromptInputTextarea placeholder="Ask about the research — e.g. “CK2 phosphorylation of SIRT1 after ionizing radiation”" />
        </PromptInputBody>
        <PromptInputFooter className="justify-end">
          <PromptInputSubmit status={submitStatus} disabled={status === 'loading'} />
        </PromptInputFooter>
      </PromptInput>

      {status === 'error' && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      {status !== 'idle' && status !== 'error' && (
        <div className="mb-4 text-sm text-muted-foreground">
          {status === 'loading' && cards.length === 0
            ? 'Searching…'
            : `${cards.length} result${cards.length === 1 ? '' : 's'} for “${activeQuery}”`}
        </div>
      )}

      {status === 'done' && cards.length === 0 && (
        <p className="text-sm text-muted-foreground">No matching papers found.</p>
      )}

      <div className="flex flex-col gap-4">
        {cards.map((hit) => (
          <ResultCard key={hit.hash} hit={hit} spansByChunk={spans} />
        ))}
      </div>
    </div>
  )
}
