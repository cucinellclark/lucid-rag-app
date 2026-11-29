/** Image manifest for a Cell Painting experiment post.

scripts/build_cellpainting_post_assets.py writes one folder per experiment
under frontend/public/cellpainting/<set>/ with manifest.json, nuclei/, and
fields/. Image paths in the manifest are relative to that folder.
*/

import { useEffect, useState } from 'react'

export type Channel = 'h2ax' | '53bp1'

export interface NucleusMeasure {
  foci: number | null
  mean_over_background: number | null
}

export interface Nucleus {
  cell_id: string
  plate: string
  well: string
  field: number | null
  dilution: string
  condition: string
  percentile: number
  group_size: number
  images: Partial<Record<Channel, string>>
  measures: Partial<Record<Channel, NucleusMeasure>>
}

export interface FieldImage {
  plate: string
  well: string
  field: number
  dilution: string
  condition: string
  nuclei: number
  image: string
}

export interface WellMeasure {
  foci: number | null
  pan_nuclear: number | null
  mean_over_background: number | null
}

export interface Well {
  plate: string
  well: string
  dilution: string
  condition: string
  n_cells: number | null
  measures: Partial<Record<Channel, WellMeasure>>
  jaccard: number | null
}

export interface Manifest {
  experiment: string
  source: string
  generated: string
  percentiles: number[]
  rank_channel: Record<string, Channel>
  plate_channels: Record<string, Channel[]>
  white_points: Record<string, Partial<Record<Channel, number>>>
  tile_px: number
  conditions: string[]
  nuclei: Nucleus[]
  fields: FieldImage[]
  wells: Well[]
}

export const CHANNEL_LABELS: Record<Channel, string> = { h2ax: 'H2AX', '53bp1': '53BP1' }

/** Dilution code used for the nuclear-stain-only (no antibody) wells. */
export const NO_ANTIBODY = 'none'

export const ANTIBODY_DILUTIONS = ['1:50', '1:100', '1:500']

/** Short labels for the treatment_label values in per_cell.csv. */
export const CONDITION_LABELS: Record<string, string> = {
  'Neg C 0uM': '0 µM',
  '0.1% DMSO': '0.1% DMSO',
  '1.5% DMSO': '1.5% DMSO',
  '0.1uM E': '0.1 µM',
  '1uM E': '1 µM',
  '10uM E': '10 µM',
  '50uM E': '50 µM',
  '100uM E': '100 µM',
}

/** The etoposide series, with 0 µM as its reference. Percent-DMSO wells stay off it. */
export const DOSE_SERIES = ['Neg C 0uM', '0.1uM E', '1uM E', '10uM E', '50uM E', '100uM E']

export function conditionLabel(condition: string): string {
  return CONDITION_LABELS[condition] ?? condition
}

export function assetUrl(set: string, path: string): string {
  return `/cellpainting/${set}/${path}`
}

const cache = new Map<string, Promise<Manifest>>()

function loadManifest(set: string): Promise<Manifest> {
  let pending = cache.get(set)
  if (!pending) {
    pending = fetch(assetUrl(set, 'manifest.json')).then((response) => {
      if (!response.ok) throw new Error(`No image manifest for ${set} (${response.status})`)
      return response.json() as Promise<Manifest>
    })
    pending.catch(() => cache.delete(set))
    cache.set(set, pending)
  }
  return pending
}

export function useManifest(set: string | undefined): { manifest: Manifest | null; error: string | null } {
  const [state, setState] = useState<{ set?: string; manifest: Manifest | null; error: string | null }>({
    manifest: null,
    error: null,
  })

  useEffect(() => {
    if (!set) return
    let live = true
    loadManifest(set)
      .then((manifest) => live && setState({ set, manifest, error: null }))
      .catch((err: unknown) => live && setState({ set, manifest: null, error: err instanceof Error ? err.message : String(err) }))
    return () => {
      live = false
    }
  }, [set])

  if (!set) return { manifest: null, error: 'No Cell Painting image set given for this post.' }
  if (state.set !== set) return { manifest: null, error: null }
  return { manifest: state.manifest, error: state.error }
}

/** Status line shown while a manifest loads or when it fails. */
export function ManifestStatus({ error }: { error: string | null }) {
  return error ? (
    <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
  ) : (
    <p className="text-sm text-muted-foreground">Loading images…</p>
  )
}
