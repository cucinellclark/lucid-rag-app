import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { fetchMeta, formatBytes, formatDate, type IndexMeta } from '@/lib/globus'
import { searchHref } from '@/files/links'

interface Props {
  /** Current search text; when set, typing updates it in place instead of navigating. */
  query?: string
  onQueryChange?: (q: string) => void
  /** Shown after the title, e.g. a breadcrumb back to an experiment. */
  children?: ReactNode
}

/** Title bar shared by every page under /files: index stats and the search box. */
export default function FilesHeader({ query, onQueryChange, children }: Props) {
  const navigate = useNavigate()
  const [meta, setMeta] = useState<IndexMeta | null>(null)
  const [metaError, setMetaError] = useState<string | null>(null)
  const [draft, setDraft] = useState(query ?? '')

  useEffect(() => setDraft(query ?? ''), [query])
  useEffect(() => {
    fetchMeta()
      .then(setMeta)
      .catch((e: Error) => setMetaError(e.message))
  }, [])

  // Pages with their own results take the text as it is typed (debounced).
  useEffect(() => {
    if (!onQueryChange || draft === (query ?? '')) return
    const t = setTimeout(() => onQueryChange(draft), 250)
    return () => clearTimeout(t)
  }, [draft, query, onQueryChange])

  return (
    <div className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="mx-auto flex max-w-[88rem] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <Link to="/files" className="text-xl font-semibold">
          Files
        </Link>
        {children}
        <p className="text-xs text-muted-foreground">
          {meta ? (
            <>
              {meta.total_files.toLocaleString()} files · {formatBytes(meta.total_bytes)} · index built{' '}
              {formatDate(meta.crawled_at)}
            </>
          ) : metaError ? (
            <span className="text-destructive">Could not reach the Globus collection: {metaError}</span>
          ) : null}
        </p>
        <form
          className="relative ml-auto w-full sm:w-80"
          onSubmit={(e) => {
            e.preventDefault()
            if (!onQueryChange && draft.trim()) navigate(searchHref(draft.trim()))
          }}
        >
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Search file and folder names"
            className="pl-8"
          />
        </form>
      </div>
    </div>
  )
}
