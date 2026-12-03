import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, FolderTree } from 'lucide-react'
import { Spinner } from '@/components/ui/spinner'
import FilesHeader from '@/components/files/FilesHeader'
import PlateViewer from '@/components/files/PlateViewer'
import { baseName, formatDate, parentPath, splitPath } from '@/lib/globus'
import { experimentTitle, fetchCatalog, orderedPlates, type Catalog, type ResolvedPlate } from '@/lib/catalog'
import { browseHref, experimentHref, plateHref } from '@/files/links'

function Neighbour({ plate, dir }: { plate: ResolvedPlate | undefined; dir: 'prev' | 'next' }) {
  if (!plate) return <span />
  return (
    <Link
      to={plateHref(plate.plate.path)}
      className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      {dir === 'prev' && <ChevronLeft className="h-4 w-4" />}
      {plate.title}
      {dir === 'next' && <ChevronRight className="h-4 w-4" />}
    </Link>
  )
}

export default function PlatePage() {
  const params = useParams()
  const path = splitPath(params['*'] ?? '').join('/')
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchCatalog()
      .then(setCatalog)
      .catch((e: Error) => setError(e.message))
  }, [])

  const raw = catalog?.plates.find((p) => p.path === path)
  const siblings = raw ? orderedPlates(catalog!.plates.filter((p) => p.experiment === raw.experiment)) : []
  const index = siblings.findIndex((p) => p.plate.path === path)
  const plate = siblings[index]

  return (
    <div className="bg-background">
      <FilesHeader>
        {plate && (
          <span className="flex items-center gap-1 text-sm text-muted-foreground">
            <ChevronRight className="h-3.5 w-3.5" />
            <Link to={experimentHref(plate.plate.experiment)} className="hover:text-foreground">
              {experimentTitle(plate.plate.experiment)}
            </Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <Link to={experimentHref(plate.plate.experiment, 'cell_painting')} className="hover:text-foreground">
              {plate.group}
            </Link>
          </span>
        )}
      </FilesHeader>

      <div className="mx-auto max-w-[88rem] space-y-4 px-4 py-6">
        {error && <p className="text-sm text-destructive">Could not load the catalog: {error}</p>}
        {!catalog && !error && <Spinner />}

        {catalog && !plate && (
          <p className="text-sm text-muted-foreground">
            This folder is not in the plate catalog; showing it as it is on disk.{' '}
            <Link to={browseHref(path)} className="text-primary hover:underline">
              Show in folders
            </Link>
          </p>
        )}

        {plate && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-start gap-4">
              <div className="space-y-1">
                <h1 className="text-2xl font-semibold">{plate.title}</h1>
                <p className="text-sm text-muted-foreground">
                  {[
                    plate.measuredAt ? `Imaged ${formatDate(plate.measuredAt)}` : null,
                    `${plate.plate.wells.length} wells`,
                    plate.plate.plate_type,
                    plate.measurement ? `measurement ${plate.measurement}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {plate.note && <p className="text-sm">{plate.note}</p>}
                <p className="break-all text-xs text-muted-foreground">
                  Plate {plate.plate.plate_id ?? '—'} · from{' '}
                  <Link
                    to={browseHref(parentPath(plate.plate.source_zip), baseName(plate.plate.source_zip))}
                    className="hover:text-foreground hover:underline"
                  >
                    {baseName(plate.plate.source_zip)}
                  </Link>
                </p>
              </div>
              <Link to={browseHref(path)} className="ml-auto flex items-center gap-1.5 text-sm text-primary hover:underline">
                <FolderTree className="h-4 w-4" /> Show in folders
              </Link>
            </div>
            <div className="flex items-center justify-between border-y py-2">
              <Neighbour plate={siblings[index - 1]} dir="prev" />
              <span className="text-xs text-muted-foreground">
                {index + 1} of {siblings.length}
              </span>
              <Neighbour plate={siblings[index + 1]} dir="next" />
            </div>
          </div>
        )}

        {catalog && <PlateViewer dir={path} />}
      </div>
    </div>
  )
}
