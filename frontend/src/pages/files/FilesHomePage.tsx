import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FolderTree } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import FilesHeader from '@/components/files/FilesHeader'
import { formatBytes } from '@/lib/globus'
import { ASSAY_LABELS, experimentTitle, fetchCatalog, type Catalog, type CatalogExperiment } from '@/lib/catalog'
import { browseHref, experimentHref } from '@/files/links'

function assayChips(e: CatalogExperiment, plates: number) {
  return Object.entries(e.assays).map(([key, a]) => {
    const label = ASSAY_LABELS[key] ?? key
    let text = label
    if (key === 'cell_painting') text = plates ? `${plates} plates` : 'Cell painting (no plates)'
    else if (key === 'sequencing_data' && a.files?.length) text = `${a.files.length} sequencing archives`
    const muted = a.status !== 'ready' || (key === 'cell_painting' && !plates)
    return (
      <Badge key={key} variant={muted ? 'outline' : 'secondary'} className={muted ? 'text-muted-foreground' : ''}>
        {text}
        {a.status === 'pending' && ' · pending'}
        {a.status === 'empty' && ' · empty'}
      </Badge>
    )
  })
}

export default function FilesHomePage() {
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchCatalog()
      .then(setCatalog)
      .catch((e: Error) => setError(e.message))
  }, [])

  const plateCount = (id: string) => catalog?.plates.filter((p) => p.experiment === id).length ?? 0
  const experiments = catalog?.experiments.filter((e) => e.kind === 'experiment') ?? []
  const others = catalog?.experiments.filter((e) => e.kind === 'other') ?? []

  return (
    <div className="bg-background">
      <FilesHeader />
      <div className="mx-auto max-w-[88rem] space-y-8 px-4 py-6">
        <div className="flex flex-wrap items-baseline gap-4">
          <p className="max-w-3xl text-sm text-muted-foreground">
            Processed data, cell-painting images and sequencing archives from each LUCID experiment, served from the
            LUCID Globus collection. Pick an experiment, or browse the folders as they are on disk.
          </p>
          <Link to={browseHref('')} className="ml-auto flex items-center gap-1.5 text-sm text-primary hover:underline">
            <FolderTree className="h-4 w-4" /> Browse all folders
          </Link>
        </div>

        {error && <p className="text-sm text-destructive">Could not load the catalog: {error}</p>}
        {!catalog && !error && <Spinner />}

        {catalog && (
          <>
            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Experiments</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {experiments.map((e) => (
                  <Link key={e.id} to={experimentHref(e.id)} className="group block">
                    <Card className="h-full cursor-pointer transition-all hover:border-primary/50 hover:shadow-lg">
                      <CardHeader className="space-y-2">
                        <CardTitle>{experimentTitle(e.id)}</CardTitle>
                        <CardDescription>
                          {[e.cell_type, e.weeks, e.lab].filter(Boolean).join(' · ')}
                        </CardDescription>
                        {e.doses && <p className="text-xs text-muted-foreground">Doses (mGy): {e.doses}</p>}
                        <div className="flex flex-wrap gap-1 pt-1">{assayChips(e, plateCount(e.id))}</div>
                      </CardHeader>
                    </Card>
                  </Link>
                ))}
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Other data</h2>
              <ul className="divide-y rounded-lg border">
                {others.map((e) => {
                  const plates = plateCount(e.id)
                  const bytes =
                    Object.values(e.assays).reduce((n, a) => n + a.total_bytes, 0) +
                    e.other_dirs.reduce((n, d) => n + d.total_bytes, 0)
                  const sets = catalog.other_image_sets.filter((s) => s.experiment === e.id).length
                  return (
                    <li key={e.id}>
                      <Link
                        to={plates ? experimentHref(e.id) : browseHref(e.path)}
                        className="flex flex-wrap items-baseline gap-x-3 px-3 py-2 text-sm hover:bg-muted"
                      >
                        <span className="font-medium">{e.id.replace(/_/g, ' ')}</span>
                        <span className="text-xs text-muted-foreground">
                          {[
                            plates ? `${plates} plates` : null,
                            sets ? `${sets} image sets` : null,
                            bytes ? formatBytes(bytes) : null,
                            e.description,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  )
}
