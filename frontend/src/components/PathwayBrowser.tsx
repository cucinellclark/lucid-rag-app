import { useEffect, useState } from 'react'
import { searchPathways } from '@/lib/api'

export const PATHWAY_LIBRARIES = [
  { id: 'MSigDB_Hallmark_2020', label: 'Hallmark' },
  { id: 'Reactome_2022', label: 'Reactome' },
  { id: 'GO_Biological_Process_2023', label: 'GO Biological Process' },
] as const

export type PathwayLibraryId = (typeof PATHWAY_LIBRARIES)[number]['id']

const BROWSE_LIMIT = 50

interface Props {
  library: PathwayLibraryId
  selectedTerm: string | null
  onLibraryChange: (library: PathwayLibraryId) => void
  onSelect: (library: PathwayLibraryId, term: string) => void
}

function libraryLabel(library: string): string {
  return PATHWAY_LIBRARIES.find((item) => item.id === library)?.label ?? library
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

export default function PathwayBrowser({ library, selectedTerm, onLibraryChange, onSelect }: Props) {
  const [query, setQuery] = useState('')
  const [terms, setTerms] = useState<string[]>([])
  const [total, setTotal] = useState(0)
  const [listError, setListError] = useState<string | null>(null)
  const [loadingList, setLoadingList] = useState(false)

  useEffect(() => {
    setQuery('')
  }, [library])

  useEffect(() => {
    const controller = new AbortController()
    const handle = setTimeout(async () => {
      setLoadingList(true)
      setListError(null)
      try {
        const data = await searchPathways(library, query.trim(), BROWSE_LIMIT, controller.signal)
        if (data.library !== library) return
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
  }, [library, query])

  return (
    <div className="space-y-3">
      <div className="inline-flex flex-wrap rounded-md border border-input p-0.5" role="group" aria-label="Pathway library">
        {PATHWAY_LIBRARIES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={library === item.id}
            onClick={() => onLibraryChange(item.id)}
            className={library === item.id
              ? 'rounded-sm bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground'
              : 'rounded-sm px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground'}
          >
            {item.label}
          </button>
        ))}
      </div>

      <input
        type="text"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={library === 'MSigDB_Hallmark_2020' ? 'Filter Hallmark gene sets' : `Search ${libraryLabel(library)}`}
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
            const selected = term === selectedTerm
            return (
              <button
                key={term}
                type="button"
                aria-pressed={selected}
                onClick={() => onSelect(library, term)}
                className={`px-3 py-2 text-left text-sm border-b border-r border-border/60
                            hover:bg-accent hover:text-accent-foreground
                            ${selected ? 'bg-primary/10 font-medium text-foreground' : ''}`}
              >
                {term}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
