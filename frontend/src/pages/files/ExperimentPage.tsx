import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ChevronRight, File, Folder, FolderTree, Images } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Spinner } from '@/components/ui/spinner'
import FilesHeader from '@/components/files/FilesHeader'
import { cn } from '@/lib/utils'
import {
  baseName,
  fetchHead,
  fetchListing,
  fileUrl,
  formatBytes,
  formatDate,
  joinPath,
  parentPath,
  type Listing,
} from '@/lib/globus'
import {
  ASSAY_LABELS,
  experimentTitle,
  fetchCatalog,
  groupPlates,
  type AssayEntry,
  type Catalog,
  type CatalogExperiment,
} from '@/lib/catalog'
import { browseHref, plateHref } from '@/files/links'

const ASSAY_ORDER = ['cell_painting', 'rnaseq', 'single_cell_rnaseq', 'sequencing_data', 'variation']

// ---------- cell painting ----------

function PlateGallery({ catalog, experiment }: { catalog: Catalog; experiment: CatalogExperiment }) {
  const plates = catalog.plates.filter((p) => p.experiment === experiment.id)
  const groups = groupPlates(plates)
  const assay = experiment.assays.cell_painting

  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">
        {plates.length} plates. Each card is one Harmony measurement: every well and channel, the field nearest the
        well centre, the middle z-plane. Well doses are not recorded in the plate files yet.
        {assay?.raw_zips ? (
          <>
            {' '}
            The {assay.raw_zips} original ZIPs ({formatBytes(assay.raw_bytes ?? 0)}) are in{' '}
            <Link to={browseHref(`${assay.path}/raw_data`)} className="text-primary hover:underline">
              raw_data
            </Link>
            ; use a Globus transfer for those.
          </>
        ) : null}
      </p>
      {groups.map(({ group, plates }) => (
        <section key={group} className="space-y-2">
          <h3 className="text-sm font-semibold">{group}</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {plates.map((p) => (
              <Link
                key={p.plate.path}
                to={plateHref(p.plate.path)}
                className={cn(
                  'group overflow-hidden rounded-lg border bg-card transition-all hover:border-primary/50 hover:shadow-md',
                  p.superseded && 'opacity-60',
                )}
              >
                <div className="aspect-square bg-black">
                  {p.plate.cover && (
                    <img
                      src={fileUrl(p.plate.cover)}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]"
                    />
                  )}
                </div>
                <div className="space-y-0.5 p-2">
                  <p className="text-sm font-medium leading-tight">{p.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {[
                      p.measuredAt ? formatDate(p.measuredAt) : null,
                      `${p.plate.wells.length} wells`,
                      p.measurement ? `measurement ${p.measurement}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {p.note && <p className="text-xs text-muted-foreground">{p.note}</p>}
                </div>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

// ---------- file-based assays ----------

function AssayPanel({ id, assay }: { id: string; assay: AssayEntry }) {
  // Contents come from the folder's own listing in the index. The catalog gives only
  // the totals here: it doesn't list files for every assay.
  const [listing, setListing] = useState<Listing | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setListing(null)
    setError(null)
    fetchListing(assay.path)
      .then((l) => live && setListing(l))
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [assay.path])

  const files = (listing?.files ?? [])
    .map((f) => ({ path: joinPath(assay.path, f.name), size: f.size }))
    .sort((a, b) => a.path.localeCompare(b.path))
  const subdirs = (listing?.dirs ?? [])
    .map((d) => ({ path: joinPath(assay.path, d.name), file_count: d.file_count, total_bytes: d.total_bytes }))
    .sort((a, b) => a.path.localeCompare(b.path))
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {assay.file_count.toLocaleString()} files · {formatBytes(assay.total_bytes)}
        {assay.status === 'pending' && ' · processing pending'}
        {assay.status === 'empty' && ' · empty'}
        {' · '}
        <Link to={browseHref(assay.path)} className="text-primary hover:underline">
          Show in folders
        </Link>
        {id === 'rnaseq' && (
          <>
            {' · '}
            <Link to="/expression" className="text-primary hover:underline">
              Gene Explorer
            </Link>
          </>
        )}
      </p>
      {id === 'sequencing_data' && files.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Raw sequencing archives. Download them with a Globus transfer, not the browser.
        </p>
      )}
      {!listing && !error && <Spinner />}
      {error && <p className="text-sm text-destructive">Could not load the folder listing: {error}</p>}
      {(files.length > 0 || subdirs.length > 0) && (
        <ul className="divide-y rounded-lg border">
          {files.map((f) => (
            <li key={f.path}>
              <Link
                to={browseHref(parentPath(f.path), baseName(f.path))}
                className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted"
              >
                <File className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 break-all">{baseName(f.path)}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatBytes(f.size)}</span>
              </Link>
            </li>
          ))}
          {subdirs.map((d) => (
            <li key={d.path}>
              <Link to={browseHref(d.path)} className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted">
                <Folder className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 break-all">{baseName(d.path)}/</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {d.file_count.toLocaleString()} files · {formatBytes(d.total_bytes)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function OtherPanel({ catalog, experiment }: { catalog: Catalog; experiment: CatalogExperiment }) {
  const sets = catalog.other_image_sets.filter((s) => s.experiment === experiment.id)
  return (
    <div className="space-y-4">
      {experiment.other_dirs.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {experiment.other_dirs.map((d) => (
            <li key={d.path}>
              <Link to={browseHref(d.path)} className="flex flex-wrap items-baseline gap-x-2 px-3 py-1.5 text-sm hover:bg-muted">
                <Folder className="h-4 w-4 shrink-0 self-center text-muted-foreground" />
                <span className="break-all">{d.path.slice(experiment.path.length + 1)}/</span>
                <span className="text-xs text-muted-foreground">
                  {d.file_count.toLocaleString()} files · {formatBytes(d.total_bytes)}
                  {d.description ? ` · ${d.description}` : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {sets.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Other image sets</h3>
          <ul className="divide-y rounded-lg border">
            {sets.map((s) => (
              <li key={s.path}>
                <Link to={browseHref(s.path)} className="flex flex-wrap items-baseline gap-x-2 px-3 py-1.5 text-sm hover:bg-muted">
                  <Images className="h-4 w-4 shrink-0 self-center text-muted-foreground" />
                  <span className="break-all">{s.path.slice(experiment.path.length + 1)}</span>
                  <span className="text-xs text-muted-foreground">
                    {s.file_count.toLocaleString()} images · {formatBytes(s.total_bytes)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function AboutPanel({ path }: { path: string }) {
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetchHead(path)
      .then((h) => setText(h.text))
      .catch((e: Error) => setError(e.message))
  }, [path])
  if (error) return <p className="text-sm text-destructive">Could not load {baseName(path)}: {error}</p>
  if (text === null) return <Spinner />
  return <pre className="whitespace-pre-wrap rounded-lg border bg-muted/30 p-4 text-xs">{text}</pre>
}

// ---------- page ----------

export default function ExperimentPage() {
  const { id = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchCatalog()
      .then(setCatalog)
      .catch((e: Error) => setError(e.message))
  }, [])

  const experiment = catalog?.experiments.find((e) => e.id === id)
  const plateCount = catalog?.plates.filter((p) => p.experiment === id).length ?? 0

  const tabs: { key: string; label: string }[] = []
  if (experiment) {
    if (plateCount) tabs.push({ key: 'cell_painting', label: `Cell painting (${plateCount})` })
    for (const key of ASSAY_ORDER) {
      if (key !== 'cell_painting' && experiment.assays[key]) tabs.push({ key, label: ASSAY_LABELS[key] ?? key })
    }
    for (const key of Object.keys(experiment.assays)) {
      if (!ASSAY_ORDER.includes(key)) tabs.push({ key, label: ASSAY_LABELS[key] ?? key })
    }
    const hasOther =
      experiment.other_dirs.length > 0 || catalog!.other_image_sets.some((s) => s.experiment === experiment.id)
    if (hasOther) tabs.push({ key: 'other', label: 'Other' })
    if (experiment.experiment_txt) tabs.push({ key: 'about', label: 'About' })
  }
  const tab = searchParams.get('tab') ?? tabs[0]?.key ?? 'about'

  return (
    <div className="bg-background">
      <FilesHeader>
        <span className="flex items-center gap-1 text-sm text-muted-foreground">
          <ChevronRight className="h-3.5 w-3.5" /> {experimentTitle(id)}
        </span>
      </FilesHeader>

      <div className="mx-auto max-w-[88rem] space-y-4 px-4 py-6">
        {error && <p className="text-sm text-destructive">Could not load the catalog: {error}</p>}
        {!catalog && !error && <Spinner />}
        {catalog && !experiment && (
          <p className="text-sm text-muted-foreground">
            No experiment “{id}” in the catalog.{' '}
            <Link to="/files" className="text-primary hover:underline">
              All experiments
            </Link>
          </p>
        )}

        {experiment && (
          <>
            <div className="flex flex-wrap items-start gap-4">
              <div className="max-w-3xl space-y-1">
                <h1 className="text-2xl font-semibold">{experimentTitle(experiment.id)}</h1>
                <p className="text-sm text-muted-foreground">
                  {[experiment.cell_type, experiment.weeks, experiment.lab].filter(Boolean).join(' · ')}
                </p>
                {experiment.doses && <p className="text-xs text-muted-foreground">Doses (mGy): {experiment.doses}</p>}
                {experiment.description && <p className="pt-1 text-sm">{experiment.description}</p>}
              </div>
              <Link
                to={browseHref(experiment.path)}
                className="ml-auto flex items-center gap-1.5 text-sm text-primary hover:underline"
              >
                <FolderTree className="h-4 w-4" /> All files
              </Link>
            </div>

            <Tabs
              value={tab}
              onValueChange={(v) => {
                const next = new URLSearchParams(searchParams)
                next.set('tab', v)
                setSearchParams(next, { replace: true })
              }}
            >
              <TabsList className="h-auto flex-wrap justify-start">
                {tabs.map((t) => (
                  <TabsTrigger key={t.key} value={t.key}>
                    {t.label}
                  </TabsTrigger>
                ))}
              </TabsList>

              {plateCount > 0 && (
                <TabsContent value="cell_painting" className="pt-2">
                  <PlateGallery catalog={catalog!} experiment={experiment} />
                </TabsContent>
              )}
              {Object.entries(experiment.assays).map(
                ([key, assay]) =>
                  key !== 'cell_painting' && (
                    <TabsContent key={key} value={key} className="pt-2">
                      <AssayPanel id={key} assay={assay} />
                    </TabsContent>
                  ),
              )}
              <TabsContent value="other" className="pt-2">
                <OtherPanel catalog={catalog!} experiment={experiment} />
              </TabsContent>
              {experiment.experiment_txt && (
                <TabsContent value="about" className="pt-2">
                  <AboutPanel path={experiment.experiment_txt} />
                </TabsContent>
              )}
            </Tabs>
          </>
        )}
      </div>
    </div>
  )
}
