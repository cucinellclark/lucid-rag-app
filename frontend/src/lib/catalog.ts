/**
 * The experiment and plate catalog (`_lucid_index/catalog.json`), written on Polaris
 * after each index build. See WebApp/WEB_APP_HANDOFF.md for the format.
 * Plate labels are parsed from folder names there; src/files/labels.ts corrects them.
 */
import { GLOBUS_BASE } from '@/lib/globus'
import { PLATE_LABEL_OVERRIDES } from '@/files/labels'

export interface CatalogFileRef {
  path: string
  size: number
}

export interface AssayEntry {
  path: string
  file_count: number
  total_bytes: number
  status: 'ready' | 'empty' | 'pending'
  plates?: number
  raw_zips?: number
  raw_bytes?: number
  files?: CatalogFileRef[]
  subdirs?: { path: string; file_count: number; total_bytes: number }[]
}

export interface CatalogExperiment {
  id: string
  path: string
  kind: 'experiment' | 'other'
  cell_type: string | null
  weeks: string | null
  doses: string | null
  lab: string | null
  experiment_txt: string | null
  description: string | null
  assays: Record<string, AssayEntry>
  other_dirs: {
    path: string
    file_count: number
    total_bytes: number
    experiment_txt?: string
    description?: string
    cell_type?: string
  }[]
}

export interface PlateLabel {
  week?: number | null
  trial?: number | null
  campaign?: number | null
  sample?: number | null
  batch?: string | null
  plate?: string | null
  replicate?: number | null
  objective?: string | null
  text?: string | null
  source?: string
  parsed_from?: string | null
}

export interface CatalogPlate {
  path: string
  experiment: string
  series: string
  source_zip: string
  plate_id: string | null
  measured_at: string | null
  plate_type: string | null
  rows: number
  cols: number
  wells: string[]
  center_field: number
  channels: Record<string, string>
  has_composites: boolean
  cover: string | null
  n_tiffs: number
  label: PlateLabel | null
}

export interface Catalog {
  version: number
  built_at: string
  index_crawled_at: string
  experiments: CatalogExperiment[]
  plates: CatalogPlate[]
  other_image_sets: { path: string; experiment: string; file_count: number; total_bytes: number; pattern: string | null }[]
}

let catalog: Promise<Catalog> | null = null

export function fetchCatalog(): Promise<Catalog> {
  if (!catalog) {
    catalog = fetch(`${GLOBUS_BASE}/_lucid_index/catalog.json`).then((r) => {
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`)
      return r.json() as Promise<Catalog>
    })
    catalog.catch(() => {
      catalog = null
    })
  }
  return catalog
}

/** "RPE1_Experiment4_Knockout_CDKN1A" -> "RPE1 Experiment 4 Knockout CDKN1A" */
export function experimentTitle(id: string): string {
  return id.replace(/_/g, ' ').replace(/Experiment(\d)/g, 'Experiment $1').replace(/\s+/g, ' ').trim()
}

// ---------- plate labels ----------

export interface ResolvedPlate {
  plate: CatalogPlate
  title: string
  group: string
  note: string | null
  superseded: boolean
  /** Harmony measurement number when the plate was imaged more than once (the `_N` suffix). */
  measurement: number | null
  measuredAt: string | null
}

function defaultGroup(l: PlateLabel): string {
  if (l.week != null) return `Week ${l.week}`
  if (l.trial != null) return `Trial ${l.trial}`
  if (l.campaign != null) return `Campaign ${l.campaign}${l.batch ? ` (${l.batch})` : ''}`
  if (l.batch) return l.batch.replace(/^Test(\d+)$/, 'Test $1')
  if (l.objective) return 'Calibration plates'
  return 'Other plates'
}

export function resolvePlate(plate: CatalogPlate): ResolvedPlate {
  const l = plate.label ?? {}
  const o = PLATE_LABEL_OVERRIDES[plate.path] ?? {}
  // "#2" is the Harmony measurement number, not a biological replicate: keep it off the title.
  const parsedTitle = (l.text ?? '').replace(/\s*·\s*#\d+$/, '').trim()
  return {
    plate,
    title: o.text ?? (parsedTitle || plate.plate_id || plate.series),
    group: o.group ?? defaultGroup(l),
    note: o.note ?? null,
    superseded: o.superseded ?? false,
    measurement: l.replicate && l.replicate > 1 ? l.replicate : null,
    measuredAt: o.measured_at ?? plate.measured_at,
  }
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Plates of one experiment, grouped for the gallery and in reading order. */
export function groupPlates(plates: CatalogPlate[]): { group: string; plates: ResolvedPlate[] }[] {
  const groups = new Map<string, ResolvedPlate[]>()
  for (const p of plates.map(resolvePlate)) {
    const list = groups.get(p.group) ?? []
    list.push(p)
    groups.set(p.group, list)
  }
  const firstDate = (list: ResolvedPlate[]) =>
    list.reduce((min, p) => (p.measuredAt && (!min || p.measuredAt < min) ? p.measuredAt : min), '' as string)
  return [...groups.entries()]
    .map(([group, list]) => ({
      group,
      plates: list.sort(
        (a, b) => Number(a.superseded) - Number(b.superseded) || collator.compare(a.title, b.title),
      ),
    }))
    .sort((a, b) => {
      // Weeks and trials in number order; everything else by date.
      const na = /^(Week|Trial) (\d+)$/.exec(a.group)
      const nb = /^(Week|Trial) (\d+)$/.exec(b.group)
      if (na && nb && na[1] === nb[1]) return Number(na[2]) - Number(nb[2])
      return (firstDate(a.plates) || '9').localeCompare(firstDate(b.plates) || '9') || collator.compare(a.group, b.group)
    })
}

/** Reading order across a whole experiment, for previous/next links. */
export function orderedPlates(plates: CatalogPlate[]): ResolvedPlate[] {
  return groupPlates(plates).flatMap((g) => g.plates)
}

export const ASSAY_LABELS: Record<string, string> = {
  cell_painting: 'Cell painting',
  rnaseq: 'RNA-seq',
  sequencing_data: 'Sequencing',
  variation: 'Variation',
  single_cell_rnaseq: 'Single cell',
}
