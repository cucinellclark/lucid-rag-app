import { useEffect, useState } from 'react'
import { searchScrnaPathways } from '@/lib/api'
import { SCRNA_COLLECTIONS, type ScrnaCollectionId, type ScrnaSource } from '@/lib/scrna'

const BROWSE_LIMIT = 50

interface Props {
  collection: ScrnaCollectionId
  source: ScrnaSource
  selectedPathway: string | null
  onCollectionChange: (collection: ScrnaCollectionId) => void
  onSourceChange: (source: ScrnaSource) => void
  onSelect: (collection: ScrnaCollectionId, pathway: string) => void
}

function listCaption(query: string, shown: number, total: number): string {
  if (query) {
    if (total === 0) return 'No matches'
    if (shown < total) return `${shown} of ${total.toLocaleString()} matches`
    return `${total.toLocaleString()} ${total === 1 ? 'match' : 'matches'}`
  }
  if (total > shown) return `First ${shown} of ${total.toLocaleString()}, alphabetical`
  return `${total.toLocaleString()} gene sets`
}

export default function ScrnaPathwayBrowser({
  collection,
  source,
  selectedPathway,
  onCollectionChange,
  onSourceChange,
  onSelect,
}: Props) {
  const [query, setQuery] = useState('')
  const [terms, setTerms] = useState<{ pathway: string; label: string }[]>([])
  const [total, setTotal] = useState(0)
  const [listError, setListError] = useState<string | null>(null)
  const [loadingList, setLoadingList] = useState(false)

  useEffect(() => {
    setQuery('')
  }, [collection, source])

  useEffect(() => {
    const controller = new AbortController()
    const handle = setTimeout(async () => {
      setLoadingList(true)
      setListError(null)
      try {
        const data = await searchScrnaPathways(collection, source, query.trim(), BROWSE_LIMIT, controller.signal)
        if (data.collection !== collection || data.source !== source) return
        setTerms(data.terms)
        setTotal(data.total)
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return
        setTerms([])
        setTotal(0)
        setListError(err instanceof Error ? err.message : 'Pathway list failed')
      } finally {
        if (!controller.signal.aborted) setLoadingList(false)
      }
    }, query.trim() ? 200 : 0)

    return () => {
      clearTimeout(handle)
      controller.abort()
    }
  }, [collection, source, query])

  const libraryLabel = SCRNA_COLLECTIONS.find((item) => item.id === collection)?.label ?? collection

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex flex-wrap rounded-md border border-input p-0.5" role="group" aria-label="Pathway library">
          {SCRNA_COLLECTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={collection === item.id}
              onClick={() => onCollectionChange(item.id)}
              className={collection === item.id
                ? 'rounded-sm bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground'
                : 'rounded-sm px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground'}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer select-none">
          <input
            type="checkbox"
            checked={source === 'abc'}
            onChange={(event) => onSourceChange(event.target.checked ? 'abc' : 'contrast')}
            className="accent-primary"
          />
          A ∩ B ∩ C
        </label>
      </div>

      <p className="text-xs text-muted-foreground">
        {source === 'abc'
          ? 'One NES per phase, from the mean log2 fold change across the clean doses A, B, and C.'
          : 'NES at each dose. Doses 0, D, and E are mixed wells. Doses A, B, and C are the clean contrasts.'}
      </p>

      <input
        type="text"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={collection === 'hallmark' ? 'Filter Hallmark gene sets' : `Search ${libraryLabel}`}
        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm
                   ring-offset-background placeholder:text-muted-foreground
                   focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
      />

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{listCaption(query.trim(), terms.length, total)}</span>
        {loadingList && <span>Loading…</span>}
      </div>

      {listError && (
        <p className="text-sm text-red-700 dark:text-red-400">{listError}</p>
      )}

      <div className="max-h-80 overflow-y-auto rounded-md border">
        <div className="grid grid-cols-1 sm:grid-cols-2">
          {terms.map((term) => {
            const selected = term.pathway === selectedPathway
            return (
              <button
                key={term.pathway}
                type="button"
                aria-pressed={selected}
                title={term.pathway}
                onClick={() => onSelect(collection, term.pathway)}
                className={`px-3 py-2 text-left text-sm border-b border-r border-border/60
                            hover:bg-accent hover:text-accent-foreground
                            ${selected ? 'bg-primary/10 font-medium text-foreground' : ''}`}
              >
                {term.label}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
