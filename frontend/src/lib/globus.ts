/**
 * Read-only client for the LUCID Globus collection over HTTPS.
 *
 * HTTPS access cannot list folders, so a crawler on Polaris writes an index into
 * the collection under `_lucid_index/` (see WebApp/WEB_APP_HANDOFF.md):
 *   _meta.json                       crawl summary
 *   _search.jsonl                    one {p, t, s} per folder, file and image set
 *   tree/<rel path>/_listing.json    one per folder
 * Everything is fetched straight from Globus (CORS is open, byte ranges work).
 */

export const GLOBUS_BASE: string =
  (import.meta.env.VITE_GLOBUS_BASE as string | undefined)?.replace(/\/$/, '') ||
  'https://g-f2ed27.fd635.8443.data.globus.org'

const INDEX = '_lucid_index'

export interface IndexMeta {
  version: number
  crawled_at: string
  root_label: string
  total_dirs: number
  total_files: number
  total_bytes: number
  image_sets: number
  errors: number
}

export interface DirEntry {
  name: string
  file_count: number
  total_bytes: number
  mtime: string
  is_image_set: boolean
}

export interface FileEntry {
  name: string
  size: number
  mtime: string
  ext: string
}

export interface ImageSetSummary {
  file_count: number
  total_bytes: number
  extensions: Record<string, number>
  pattern: string | null
  pattern_fields: Record<string, { min: number; max: number; distinct?: number; width?: number }> | null
  samples: string[]
  subset_json?: string
  thumbs?: string
  kind?: 'thumbnails'
}

export interface Listing {
  version: number
  path: string
  crawled_at: string
  dirs: DirEntry[]
  files: FileEntry[]
  image_set: ImageSetSummary | null
  truncated: boolean
  total_files?: number
  error?: string
}

export type SearchKind = 'd' | 'f' | 'i'
export interface SearchRow {
  p: string
  t: SearchKind
  s: number
}

/** subset.json written beside each extracted Harmony measurement. */
export interface SubsetFile {
  name: string
  row: number
  col: number
  well: string
  field: number
  plane: number
  channel: number
  size: number
}
export interface Subset {
  source_zip: string
  source_measurement: string
  rule: string
  center_field: number
  mid_plane: Record<string, number>
  plate: Record<string, string>
  channels: Record<string, Record<string, string | null>>
  files: SubsetFile[]
}

export interface ThumbsInfo {
  n_composites?: number
  windows?: Record<string, [number, number]>
  composite?: Record<'R' | 'G' | 'B', { channel: number; name: string | null }>
}

// ---------- paths ----------

/** Split a collection path into its parts, dropping empty ones. */
export function splitPath(path: string): string[] {
  return path.split('/').filter(Boolean)
}

export function joinPath(...parts: string[]): string {
  return parts.flatMap(splitPath).join('/')
}

export function parentPath(path: string): string {
  return splitPath(path).slice(0, -1).join('/')
}

export function baseName(path: string): string {
  const parts = splitPath(path)
  return parts[parts.length - 1] ?? ''
}

/** Names contain spaces and other characters, so encode each part on its own. */
export function encodePath(path: string): string {
  return splitPath(path).map(encodeURIComponent).join('/')
}

/** Direct HTTPS URL of a file in the collection. */
export function fileUrl(path: string): string {
  return `${GLOBUS_BASE}/${encodePath(path)}`
}

/** The same file, saved instead of opened: `?download` makes Globus send it as
 * an attachment. A link's `download` attribute is ignored across sites. */
export function downloadUrl(path: string): string {
  return `${fileUrl(path)}?download`
}

function listingUrl(path: string): string {
  const rel = encodePath(path)
  return `${GLOBUS_BASE}/${INDEX}/tree/${rel ? rel + '/' : ''}_listing.json`
}

// ---------- fetching (cached per session) ----------

const cache = new Map<string, Promise<unknown>>()

function cachedJson<T>(url: string): Promise<T> {
  let p = cache.get(url) as Promise<T> | undefined
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${r.status} ${r.statusText} — ${url}`)
      return r.json() as Promise<T>
    })
    // Don't keep failures around; a retry should try again.
    p.catch(() => cache.delete(url))
    cache.set(url, p)
  }
  return p
}

export const fetchMeta = () => cachedJson<IndexMeta>(`${GLOBUS_BASE}/${INDEX}/_meta.json`)

export const fetchListing = (path: string) => cachedJson<Listing>(listingUrl(path))

export const fetchSubset = (path: string) => cachedJson<Subset>(fileUrl(path))

export const fetchThumbsInfo = (thumbsDir: string) =>
  cachedJson<ThumbsInfo>(fileUrl(joinPath(thumbsDir, 'thumbs.json')))

let searchRows: Promise<SearchRow[]> | null = null

/** The whole-collection search file (~1.8 MB, ~13k rows). Loaded once, on first search. */
export function fetchSearchRows(): Promise<SearchRow[]> {
  if (!searchRows) {
    searchRows = fetch(`${GLOBUS_BASE}/${INDEX}/_search.jsonl`)
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status} ${r.statusText}`)
        return r.text()
      })
      .then((text) =>
        text
          .split('\n')
          .filter((l) => l.trim())
          .map((l) => JSON.parse(l) as SearchRow),
      )
    searchRows.catch(() => {
      searchRows = null
    })
  }
  return searchRows
}

/** All whitespace-separated terms must appear in the path (case-insensitive). */
export function searchCollection(rows: SearchRow[], query: string, limit = 300): SearchRow[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return []
  const out: SearchRow[] = []
  for (const r of rows) {
    const p = r.p.toLowerCase()
    if (terms.every((t) => p.includes(t))) {
      out.push(r)
      if (out.length >= limit) break
    }
  }
  return out
}

/** First `bytes` of a file, via an HTTP range request. */
export async function fetchHead(path: string, bytes = 65536): Promise<{ text: string; partial: boolean }> {
  const r = await fetch(fileUrl(path), { headers: { Range: `bytes=0-${bytes - 1}` } })
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`)
  const buf = await r.arrayBuffer()
  const partial = r.status === 206 && buf.byteLength >= bytes
  return { text: new TextDecoder('utf-8', { fatal: false }).decode(buf), partial }
}

// ---------- cell painting helpers ----------

const pad2 = (n: number) => String(n).padStart(2, '0')

/** Thumbnail of one TIFF: same stem, .png, in thumbs/. */
export function thumbName(tiffName: string): string {
  return tiffName.replace(/\.tiff?$/i, '.png')
}

/** RGB composite for a well and field: thumbs/rRRcCCfFF_composite.png. */
export function compositeName(row: number, col: number, field: number): string {
  return `r${pad2(row)}c${pad2(col)}f${pad2(field)}_composite.png`
}

export function wellLabel(row: number, col: number): string {
  return `${String.fromCharCode(64 + row)}${col}`
}

// ---------- formatting ----------

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return n === 0 ? '0 B' : '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  const i = Math.min(units.length - 1, Math.floor(Math.log10(n) / 3))
  const v = n / 10 ** (i * 3)
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`
}

export function formatDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toISOString().slice(0, 10)
}

export type PreviewKind = 'table' | 'text' | 'image' | 'pdf' | 'html' | 'none'

const TEXT_EXT = new Set(['txt', 'md', 'log', 'json', 'xml', 'yaml', 'yml', 'py', 'r', 'sh', 'cppipe', 'gtf', 'bed', 'vcf', 'maf', 'fa', 'fasta', 'ini', 'cfg'])

/** What inline preview a file gets. Big archives and raw data are download-only. */
export function previewKind(f: { name: string; ext: string; size: number }): PreviewKind {
  const ext = (f.ext || f.name.split('.').pop() || '').toLowerCase()
  if (ext === 'csv' || ext === 'tsv') return 'table'
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return f.size < 50e6 ? 'image' : 'none'
  if (ext === 'pdf') return f.size < 100e6 ? 'pdf' : 'none'
  if (ext === 'html' || ext === 'htm') return 'html'
  if (TEXT_EXT.has(ext)) return 'text'
  return 'none'
}
