import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ChevronRight, File, Folder, FolderOpen, Images, TriangleAlert } from 'lucide-react'
import { Spinner } from '@/components/ui/spinner'
import FilePreview from '@/components/files/FilePreview'
import FilesHeader from '@/components/files/FilesHeader'
import PlateViewer from '@/components/files/PlateViewer'
import { cn } from '@/lib/utils'
import {
  GLOBUS_BASE,
  baseName,
  fetchListing,
  fetchSearchRows,
  formatBytes,
  formatDate,
  joinPath,
  parentPath,
  searchCollection,
  splitPath,
  type Listing,
  type SearchRow,
} from '@/lib/globus'
import { fetchCatalog, resolvePlate, type ResolvedPlate } from '@/lib/catalog'
import { browseHref, plateHref } from '@/files/links'

const filesHref = browseHref

/** Catalog plates by folder path, so measurement folders can show a readable label. */
function usePlateLabels(): Map<string, ResolvedPlate> {
  const [map, setMap] = useState<Map<string, ResolvedPlate>>(new Map())
  useEffect(() => {
    let live = true
    fetchCatalog()
      .then((c) => live && setMap(new Map(c.plates.map((p) => [p.path, resolvePlate(p)]))))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return map
}

function useListing(path: string) {
  const [state, setState] = useState<{ path: string; listing?: Listing; error?: string }>({ path })
  useEffect(() => {
    let live = true
    setState({ path })
    fetchListing(path)
      .then((listing) => live && setState({ path, listing }))
      .catch((e: Error) => live && setState({ path, error: e.message }))
    return () => {
      live = false
    }
  }, [path])
  return state.path === path ? state : { path }
}

// ---------- folder tree ----------

function TreeNode({ path, name, isImageSet, current, depth }: {
  path: string
  name: string
  isImageSet: boolean
  current: string
  depth: number
}) {
  const onCurrentBranch = current === path || current.startsWith(path + '/')
  const [open, setOpen] = useState(onCurrentBranch)
  useEffect(() => {
    if (onCurrentBranch) setOpen(true)
  }, [onCurrentBranch])

  const canOpen = !isImageSet
  const Icon = isImageSet ? Images : open ? FolderOpen : Folder

  return (
    <li>
      <div
        className={cn(
          'flex items-center gap-1 rounded px-1 py-0.5 text-sm hover:bg-muted',
          current === path && 'bg-muted font-medium',
        )}
        style={{ paddingLeft: depth * 12 + 4 }}
      >
        <button
          type="button"
          className={cn('shrink-0 text-muted-foreground', !canOpen && 'invisible')}
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? 'Collapse' : 'Expand'}
        >
          <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-90')} />
        </button>
        <Link to={filesHref(path)} className="flex min-w-0 items-center gap-1.5" title={name}>
          <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{name}</span>
        </Link>
      </div>
      {open && canOpen && <TreeChildren path={path} current={current} depth={depth + 1} />}
    </li>
  )
}

function TreeChildren({ path, current, depth }: { path: string; current: string; depth: number }) {
  const { listing, error } = useListing(path)
  if (error) return <p className="px-2 text-xs text-destructive">{error}</p>
  if (!listing) return <Spinner className="ml-6 size-3" />
  if (!listing.dirs.length) return null
  return (
    <ul>
      {[...listing.dirs].sort((a, b) => a.name.localeCompare(b.name)).map((d) => (
        <TreeNode
          key={d.name}
          path={joinPath(path, d.name)}
          name={d.name}
          isImageSet={d.is_image_set}
          current={current}
          depth={depth}
        />
      ))}
    </ul>
  )
}

// ---------- breadcrumb ----------

function Breadcrumb({ path, label }: { path: string; label: string }) {
  const parts = splitPath(path)
  return (
    <nav className="flex flex-wrap items-center gap-1 text-sm">
      <Link to={filesHref('')} className="text-muted-foreground hover:text-foreground">
        {label}
      </Link>
      {parts.map((p, i) => (
        <span key={i} className="flex items-center gap-1">
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
          {i === parts.length - 1 ? (
            <span className="font-medium break-all">{p}</span>
          ) : (
            <Link to={filesHref(parts.slice(0, i + 1).join('/'))} className="text-muted-foreground hover:text-foreground break-all">
              {p}
            </Link>
          )}
        </span>
      ))}
    </nav>
  )
}

// ---------- search ----------

function SearchResults({ query }: { query: string }) {
  const [rows, setRows] = useState<SearchRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetchSearchRows()
      .then(setRows)
      .catch((e: Error) => setError(e.message))
  }, [])
  const hits = useMemo(() => (rows ? searchCollection(rows, query) : []), [rows, query])

  if (error) return <p className="text-sm text-destructive">Could not load the search index: {error}</p>
  if (!rows) return <Spinner />
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {hits.length >= 300 ? 'First 300 matches' : `${hits.length} matches`} for “{query}”. Image files inside an image set
        are not listed one by one; search for the folder instead.
      </p>
      <ul className="divide-y rounded-lg border">
        {hits.map((r) => {
          const Icon = r.t === 'd' ? Folder : r.t === 'i' ? Images : File
          const to = r.t === 'f' ? filesHref(parentPath(r.p), baseName(r.p)) : filesHref(r.p)
          return (
            <li key={r.p}>
              <Link to={to} className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted">
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 break-all">
                  <span className="text-muted-foreground">{parentPath(r.p) && parentPath(r.p) + '/'}</span>
                  {baseName(r.p)}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(r.s)}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// ---------- folder view ----------

function ImageSetCard({ listing }: { listing: Listing }) {
  const set = listing.image_set!
  const plateDir = set.subset_json ? parentPath(set.subset_json) : null
  return (
    <div className="space-y-2 rounded-lg border bg-muted/30 p-4 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <Images className="h-4 w-4" /> Image set: {set.file_count.toLocaleString()} images, {formatBytes(set.total_bytes)}
      </p>
      <p className="text-xs text-muted-foreground">
        Images in this folder are summarized, not listed one by one.
        {Object.entries(set.extensions)
          .map(([e, n]) => ` ${n.toLocaleString()} .${e}`)
          .join(',')}
      </p>
      {set.pattern && (
        <p className="text-xs">
          Name pattern: <code className="rounded bg-muted px-1">{set.pattern}</code>
          {set.pattern_fields &&
            Object.entries(set.pattern_fields).map(([k, v]) => (
              <span key={k} className="ml-2 text-muted-foreground">
                {k} {v.min}–{v.max}
              </span>
            ))}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Examples: {set.samples.map((s) => <code key={s} className="mr-1 rounded bg-muted px-1">{s}</code>)}
      </p>
      {plateDir && plateDir !== listing.path && (
        <Link to={filesHref(plateDir)} className="inline-block text-xs text-primary hover:underline">
          Open the plate view for this measurement →
        </Link>
      )}
    </div>
  )
}

function FolderView({ path, selectedFile }: { path: string; selectedFile: string | null }) {
  const navigate = useNavigate()
  const { listing, error } = useListing(path)
  const plates = usePlateLabels()

  if (error) {
    return (
      <p className="text-sm text-destructive">
        No listing for this folder. It may not exist, or the index may be older than the folder. ({error})
      </p>
    )
  }
  if (!listing) return <Spinner />

  const isPlate = listing.files.some((f) => f.name === 'subset.json')
  const file = selectedFile ? listing.files.find((f) => f.name === selectedFile) : undefined
  const dirs = [...listing.dirs].sort((a, b) => a.name.localeCompare(b.name))
  const files = [...listing.files].sort((a, b) => a.name.localeCompare(b.name))

  const table = (
    <div className="overflow-hidden rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted/60 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-1.5 text-left font-medium">Name</th>
            <th className="px-3 py-1.5 text-right font-medium">Size</th>
            <th className="hidden px-3 py-1.5 text-right font-medium sm:table-cell">Items</th>
            <th className="hidden px-3 py-1.5 text-right font-medium md:table-cell">Modified</th>
          </tr>
        </thead>
        <tbody>
          {path && (
            <tr className="border-t hover:bg-muted/40">
              <td colSpan={4} className="px-3 py-1">
                <Link to={filesHref(parentPath(path))} className="text-muted-foreground">
                  ..
                </Link>
              </td>
            </tr>
          )}
          {dirs.map((d) => (
            <tr key={d.name} className="border-t hover:bg-muted/40">
              <td className="px-3 py-1">
                <Link to={filesHref(joinPath(path, d.name))} className="flex items-center gap-2">
                  {d.is_image_set ? (
                    <Images className="h-4 w-4 shrink-0 text-primary" />
                  ) : (
                    <Folder className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  {plates.get(joinPath(path, d.name)) ? (
                    <span className="min-w-0">
                      <span className="block">{plates.get(joinPath(path, d.name))!.title}</span>
                      <span className="block break-all text-xs text-muted-foreground">{d.name}</span>
                    </span>
                  ) : (
                    <span className="break-all">{d.name}</span>
                  )}
                </Link>
              </td>
              <td className="px-3 py-1 text-right tabular-nums">{formatBytes(d.total_bytes)}</td>
              <td className="hidden px-3 py-1 text-right tabular-nums text-muted-foreground sm:table-cell">
                {d.file_count.toLocaleString()}
              </td>
              <td className="hidden px-3 py-1 text-right text-muted-foreground md:table-cell">{formatDate(d.mtime)}</td>
            </tr>
          ))}
          {files.map((f) => (
            <tr
              key={f.name}
              className={cn('cursor-pointer border-t hover:bg-muted/40', f.name === selectedFile && 'bg-muted')}
              onClick={() => navigate(filesHref(path, f.name === selectedFile ? undefined : f.name), { replace: true })}
            >
              <td className="px-3 py-1">
                <span className="flex items-center gap-2">
                  <File className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="break-all">{f.name}</span>
                </span>
              </td>
              <td className="px-3 py-1 text-right tabular-nums">{formatBytes(f.size)}</td>
              <td className="hidden sm:table-cell" />
              <td className="hidden px-3 py-1 text-right text-muted-foreground md:table-cell">{formatDate(f.mtime)}</td>
            </tr>
          ))}
          {!dirs.length && !files.length && (
            <tr className="border-t">
              <td colSpan={4} className="px-3 py-2 text-muted-foreground">
                {listing.image_set ? 'No other files.' : 'Empty folder.'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )

  return (
    <div className="space-y-4">
      {listing.error && (
        <p className="flex items-center gap-2 text-sm text-amber-700">
          <TriangleAlert className="h-4 w-4" /> The crawler could not read part of this folder: {listing.error}
        </p>
      )}
      {listing.truncated && (
        <p className="flex items-center gap-2 text-sm text-amber-700">
          <TriangleAlert className="h-4 w-4" /> Showing the first {listing.files.length.toLocaleString()} of{' '}
          {(listing.total_files ?? 0).toLocaleString()} files.
        </p>
      )}
      {listing.image_set && <ImageSetCard listing={listing} />}
      {isPlate && (
        <section className="space-y-2">
          <h2 className="flex items-baseline gap-3 text-sm font-semibold">
            {plates.get(path)?.title ?? 'Plate'}
            <Link to={plateHref(path)} className="text-xs font-normal text-primary hover:underline">
              Open plate page →
            </Link>
          </h2>
          <PlateViewer dir={path} />
        </section>
      )}
      <div className={cn('grid gap-4', file && 'xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]')}>
        {table}
        {file && (
          <div className="xl:sticky xl:top-16 xl:max-h-[calc(100vh-5rem)]">
            <FilePreview dir={path} file={file} onClose={() => navigate(filesHref(path), { replace: true })} />
          </div>
        )}
      </div>
    </div>
  )
}

// ---------- page ----------

export default function FilesPage() {
  const params = useParams()
  const path = splitPath(params['*'] ?? '').join('/')
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') ?? ''
  const selectedFile = searchParams.get('f')
  const setQuery = useCallback(
    (q: string) => {
      const next = new URLSearchParams(searchParams)
      if (q.trim()) next.set('q', q)
      else next.delete('q')
      next.delete('f')
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams],
  )

  const label = 'LUCID'

  return (
    <div className="bg-background">
      <FilesHeader query={query} onQueryChange={setQuery}>
        <span className="text-sm text-muted-foreground">All folders</span>
      </FilesHeader>

      <div className="mx-auto grid max-w-[88rem] gap-6 px-4 py-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <div className="sticky top-16 max-h-[calc(100vh-5rem)] overflow-auto pr-1">
            <Link
              to={filesHref('')}
              className={cn('block rounded px-2 py-0.5 text-sm hover:bg-muted', !path && 'bg-muted font-medium')}
            >
              {label}
            </Link>
            <TreeChildren path="" current={path} depth={0} />
          </div>
        </aside>

        <main className="min-w-0 space-y-4">
          {query ? (
            <SearchResults query={query} />
          ) : (
            <>
              <Breadcrumb path={path} label={label} />
              <FolderView path={path} selectedFile={selectedFile} />
            </>
          )}
          <p className="pt-4 text-xs text-muted-foreground">
            Files are served read-only from the LUCID Globus collection ({new URL(GLOBUS_BASE).host}). For large
            downloads, use a Globus transfer instead of the browser.
          </p>
        </main>
      </div>
    </div>
  )
}
