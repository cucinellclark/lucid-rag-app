import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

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
  generateAnswerStream,
  retrieveSources,
  type Source,
  type StoreStats,
} from '@/lib/api'

type Status = 'idle' | 'retrieving' | 'generating' | 'done' | 'error'

export default function RagPage() {
  const [sources, setSources] = useState<Source[]>([])
  const [answer, setAnswer] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [stats, setStats] = useState<StoreStats | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const ac = new AbortController()
    fetchStats(ac.signal).then(setStats)
    return () => ac.abort()
  }, [])

  // "Ask about this" on hypothesis pages and the home prompt link here with ?q=.
  const [searchParams] = useSearchParams()
  const linkedQuery = searchParams.get('q')
  useEffect(() => {
    if (linkedQuery) void handleSubmit({ text: linkedQuery, files: [] })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedQuery])

  async function handleSubmit(message: PromptInputMessage) {
    const query = message.text.trim()
    if (!query) return

    abortRef.current?.abort()
    const ac = new AbortController()
    abortRef.current = ac

    setSources([])
    setAnswer('')
    setError('')
    setStatus('retrieving')
    setActiveQuery(query)

    try {
      const results = await retrieveSources(query, 10, ac.signal)
      setSources(results)

      if (results.length === 0) {
        setStatus('done')
        return
      }

      setStatus('generating')
      await generateAnswerStream(
        query,
        results,
        (token) => setAnswer((prev) => prev + token),
        ac.signal,
      )
      setStatus('done')
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        setError((e as Error).message)
        setStatus('error')
      }
    }
  }

  const submitStatus =
    status === 'retrieving' || status === 'generating'
      ? 'streaming'
      : status === 'error'
        ? 'error'
        : 'ready'

  const chunkCount = stats?.vector.available ? stats.vector.count : null

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <header className="mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">LUCID Discovery Search</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Semantic retrieval across the low-dose radiation literature.
            </p>
            {chunkCount != null && (
              <p className="mt-1 text-xs text-muted-foreground">
                {chunkCount.toLocaleString()} passages indexed
              </p>
            )}
          </div>
        </div>
      </header>

      <PromptInput onSubmit={handleSubmit} className="mb-8">
        <PromptInputBody>
          <PromptInputTextarea placeholder='Ask about the research — e.g. "CK2 phosphorylation of SIRT1 after ionizing radiation"' />
        </PromptInputBody>
        <PromptInputFooter className="justify-end">
          <PromptInputSubmit
            status={submitStatus}
            disabled={status === 'retrieving' || status === 'generating'}
          />
        </PromptInputFooter>
      </PromptInput>

      {status === 'error' && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      {status !== 'idle' && status !== 'error' && (
        <div className="mb-4 text-sm text-muted-foreground">
          {status === 'retrieving'
            ? 'Searching…'
            : `${sources.length} result${sources.length === 1 ? '' : 's'} for "${activeQuery}"`}
        </div>
      )}

      {(answer || status === 'generating') && (
        <div className="mb-6 rounded-md border bg-muted/30 p-4 text-sm whitespace-pre-wrap">
          {answer || 'Generating answer…'}
        </div>
      )}

      {status === 'done' && sources.length === 0 && (
        <p className="text-sm text-muted-foreground">No matching passages found.</p>
      )}

      <div className="flex flex-col gap-4">
        {sources.map((source) => (
          <ResultCard key={source.chunk_id} source={source} />
        ))}
      </div>
    </div>
  )
}
