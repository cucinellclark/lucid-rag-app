import { useEffect, useMemo, useState } from 'react'
import { Download, X } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import {
  compositeName,
  fetchSubset,
  fetchThumbsInfo,
  fileUrl,
  formatBytes,
  joinPath,
  thumbName,
  wellLabel,
  type Subset,
  type SubsetFile,
  type ThumbsInfo,
} from '@/lib/globus'

type View = 'composite' | number

/** "PhenoVue Fluor 488ex 500-530em" -> "Fluor 488ex 500-530em" */
function shortChannel(name: string | null | undefined, ch: number): string {
  if (!name) return `ch${ch}`
  return name.replace(/^PhenoVue\s+/i, '').replace(/_Ex\d+$/, '')
}

interface Props {
  /** Measurement folder: holds subset.json, Images/ and thumbs/. */
  dir: string
}

/**
 * Plate map for one extracted Harmony measurement. Shows the PNG previews made on
 * Polaris (one field and one z-plane per well); originals are linked for download.
 */
export default function PlateViewer({ dir }: Props) {
  const [subset, setSubset] = useState<Subset | null>(null)
  const [thumbs, setThumbs] = useState<ThumbsInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<View>('composite')
  const [well, setWell] = useState<string | null>(null)

  const thumbsDir = joinPath(dir, 'thumbs')

  useEffect(() => {
    let live = true
    setSubset(null)
    setThumbs(null)
    setError(null)
    setWell(null)
    fetchSubset(joinPath(dir, 'subset.json'))
      .then((s) => live && setSubset(s))
      .catch((e: Error) => live && setError(e.message))
    fetchThumbsInfo(thumbsDir)
      .then((t) => live && setThumbs(t))
      .catch(() => live && setThumbs({}))
    return () => {
      live = false
    }
  }, [dir, thumbsDir])

  const hasComposite = (thumbs?.n_composites ?? 0) > 0
  useEffect(() => {
    if (thumbs && !hasComposite) setView((v) => (v === 'composite' ? 2 : v))
  }, [thumbs, hasComposite])

  const layout = useMemo(() => {
    if (!subset) return null
    const byWell = new Map<string, SubsetFile[]>()
    for (const f of subset.files) {
      const list = byWell.get(f.well) ?? []
      list.push(f)
      byWell.set(f.well, list)
    }
    for (const list of byWell.values()) list.sort((a, b) => a.channel - b.channel)
    const maxRow = Math.max(0, ...subset.files.map((f) => f.row))
    const maxCol = Math.max(0, ...subset.files.map((f) => f.col))
    const rows = Math.max(Number(subset.plate?.PlateRows) || 0, maxRow)
    const cols = Math.max(Number(subset.plate?.PlateColumns) || 0, maxCol)
    const channels = [...new Set(subset.files.map((f) => f.channel))].sort((a, b) => a - b)
    return { byWell, rows, cols, channels }
  }, [subset])

  if (error) return <p className="text-sm text-destructive">Could not load subset.json: {error}</p>
  if (!subset || !layout || !thumbs) return <Spinner />

  const channelName = (ch: number) => shortChannel(subset.channels?.[String(ch)]?.ChannelName as string | null, ch)
  const comp = thumbs.composite

  const imageFor = (files: SubsetFile[]): string | null => {
    if (view === 'composite') {
      const f = files[0]
      return fileUrl(joinPath(thumbsDir, compositeName(f.row, f.col, f.field)))
    }
    const f = files.find((x) => x.channel === view)
    return f ? fileUrl(joinPath(thumbsDir, thumbName(f.name))) : null
  }

  const selected = well ? layout.byWell.get(well) : undefined

  return (
    <div className="space-y-4">
      <div className="space-y-1 text-xs text-muted-foreground">
        <p>
          {subset.plate?.PlateID ?? 'Plate'}
          {subset.plate?.PlateTypeName ? ` · ${subset.plate.PlateTypeName}` : ''} · {layout.byWell.size} wells imaged ·
          field {subset.center_field} (nearest the well centre), middle z-plane. 8-bit previews with a fixed contrast
          window per channel, so wells on this plate are comparable.
        </p>
      </div>

      <div className="flex flex-wrap gap-1">
        {hasComposite && (
          <Button size="xs" variant={view === 'composite' ? 'default' : 'outline'} onClick={() => setView('composite')}>
            Composite
          </Button>
        )}
        {layout.channels.map((ch) => (
          <Button key={ch} size="xs" variant={view === ch ? 'default' : 'outline'} onClick={() => setView(ch)}>
            {ch} · {channelName(ch)}
          </Button>
        ))}
      </div>
      {view === 'composite' && comp && (
        <p className="text-xs text-muted-foreground">
          <span className="text-red-600">Red</span> {channelName(comp.R.channel)} ·{' '}
          <span className="text-green-600">green</span> {channelName(comp.G.channel)} ·{' '}
          <span className="text-blue-600">blue</span> {channelName(comp.B.channel)}
        </p>
      )}

      <div className="overflow-x-auto">
        <div
          className="grid min-w-[36rem] gap-1"
          style={{ gridTemplateColumns: `1.25rem repeat(${layout.cols}, minmax(0, 1fr))` }}
        >
          <div />
          {Array.from({ length: layout.cols }, (_, c) => (
            <div key={c} className="text-center text-[10px] text-muted-foreground">
              {c + 1}
            </div>
          ))}
          {Array.from({ length: layout.rows }, (_, r) => (
            <PlateRow
              key={r}
              row={r + 1}
              cols={layout.cols}
              byWell={layout.byWell}
              imageFor={imageFor}
              selected={well}
              onSelect={setWell}
            />
          ))}
        </div>
      </div>

      {selected && well && (
        <div className="rounded-lg border p-3">
          <div className="mb-2 flex items-center gap-2">
            <h3 className="flex-1 text-sm font-semibold">
              Well {wellLabel(selected[0].row, selected[0].col)} · field {selected[0].field}
            </h3>
            <Button variant="ghost" size="icon-sm" onClick={() => setWell(null)} aria-label="Close well">
              <X />
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {hasComposite && (
              <figure className="space-y-1">
                <img
                  src={fileUrl(joinPath(thumbsDir, compositeName(selected[0].row, selected[0].col, selected[0].field)))}
                  alt="composite"
                  className="aspect-square w-full rounded bg-black object-contain"
                />
                <figcaption className="text-xs">Composite</figcaption>
              </figure>
            )}
            {selected.map((f) => (
              <figure key={f.name} className="space-y-1">
                <a href={fileUrl(joinPath(thumbsDir, thumbName(f.name)))} target="_blank" rel="noreferrer">
                  <img
                    src={fileUrl(joinPath(thumbsDir, thumbName(f.name)))}
                    alt={f.name}
                    loading="lazy"
                    className="aspect-square w-full rounded bg-black object-contain"
                  />
                </a>
                <figcaption className="flex items-center gap-1 text-xs">
                  <span className="flex-1 truncate" title={f.name}>
                    ch{f.channel} · {channelName(f.channel)} · p{f.plane}
                  </span>
                  <a
                    href={fileUrl(joinPath(dir, 'Images', f.name))}
                    download={f.name}
                    title={`16-bit TIFF, ${formatBytes(f.size)}`}
                    className={buttonVariants({ variant: 'ghost', size: 'icon-xs' })}
                  >
                    <Download />
                  </a>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function PlateRow({
  row,
  cols,
  byWell,
  imageFor,
  selected,
  onSelect,
}: {
  row: number
  cols: number
  byWell: Map<string, SubsetFile[]>
  imageFor: (files: SubsetFile[]) => string | null
  selected: string | null
  onSelect: (well: string) => void
}) {
  const rowLetter = String.fromCharCode(64 + row)
  return (
    <>
      <div className="flex items-center text-[10px] text-muted-foreground">{rowLetter}</div>
      {Array.from({ length: cols }, (_, c) => {
        const key = `${rowLetter}${String(c + 1).padStart(2, '0')}`
        const files = byWell.get(key)
        if (!files) return <div key={c} className="aspect-square rounded-sm border border-dashed border-muted" />
        const src = imageFor(files)
        return (
          <button
            key={c}
            type="button"
            onClick={() => onSelect(key)}
            title={`${rowLetter}${c + 1}`}
            className={cn(
              'aspect-square overflow-hidden rounded-sm bg-black ring-offset-1 hover:ring-2 hover:ring-primary/60',
              selected === key && 'ring-2 ring-primary',
            )}
          >
            {src && <img src={src} alt={`${rowLetter}${c + 1}`} loading="lazy" className="h-full w-full object-cover" />}
          </button>
        )
      })}
    </>
  )
}
