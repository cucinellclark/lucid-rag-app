/** Grid of representative nuclei: treatment across, intensity percentile down.

The nuclei are picked by the build script, not by hand: in each plate,
dilution, and treatment, the one nearest each percentile of the plate's
marker intensity. Clicking a tile shows it larger with its measurements.
*/

import { useState } from 'react'
import { Toggle, plateOptions } from './controls'
import {
  ANTIBODY_DILUTIONS,
  CHANNEL_LABELS,
  NO_ANTIBODY,
  ManifestStatus,
  assetUrl,
  conditionLabel,
  useManifest,
  type Channel,
  type Nucleus,
} from './manifest'

type ChannelView = Channel | 'both'

interface Props {
  set: string | undefined
  plate?: string
  dilution?: string
  channel?: string
}

const TILE_PX = 80

function ordinal(n: number): string {
  return `${n}th`
}

function formatRatio(value: number | null | undefined): string {
  return typeof value === 'number' ? `${value.toFixed(1)}×` : 'n/a'
}

export default function NucleusGallery({ set, plate: initialPlate = 'P3', dilution: initialDilution = '1:100', channel }: Props) {
  const { manifest, error } = useManifest(set)
  const [plate, setPlate] = useState(initialPlate)
  const [dilution, setDilution] = useState(initialDilution)
  const [view, setView] = useState<ChannelView>(channel === 'h2ax' || channel === '53bp1' ? channel : 'both')
  const [selected, setSelected] = useState<string | null>(null)

  if (!manifest || !set) return <ManifestStatus error={error} />

  const plateChannels = manifest.plate_channels[plate] ?? []
  const shown: Channel[] = view === 'both' || !plateChannels.includes(view) ? plateChannels : [view]
  const columns: { dilution: string; condition: string; label: string }[] = [
    { dilution: NO_ANTIBODY, condition: 'Neg C 0uM', label: 'No antibody' },
    ...manifest.conditions.map((condition) => ({ dilution, condition, label: conditionLabel(condition) })),
  ]
  const lookup = new Map<string, Nucleus>()
  manifest.nuclei
    .filter((n) => n.plate === plate)
    .forEach((n) => lookup.set(`${n.dilution}|${n.condition}|${n.percentile}`, n))
  const active = selected ? manifest.nuclei.find((n) => n.cell_id === selected) : undefined

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Toggle
          label="Plate"
          options={plateOptions(manifest.plate_channels)}
          value={plate}
          onChange={(value) => {
            setPlate(value)
            setSelected(null)
          }}
        />
        <Toggle
          label="Dilution"
          options={ANTIBODY_DILUTIONS.map((value) => ({ value, label: value }))}
          value={dilution}
          onChange={setDilution}
        />
        {plateChannels.length > 1 && (
          <Toggle<ChannelView>
            label="Channel"
            options={[
              { value: 'both', label: 'Both' },
              ...plateChannels.map((value) => ({ value, label: CHANNEL_LABELS[value] })),
            ]}
            value={view}
            onChange={setView}
          />
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border bg-neutral-950 p-2">
        <table className="border-separate border-spacing-1 text-xs text-neutral-300">
          <thead>
            <tr>
              <th className="pr-1 text-left font-normal">Percentile</th>
              {columns.map((column) => (
                <th
                  key={`${column.dilution}|${column.condition}`}
                  className={`font-normal ${column.dilution === NO_ANTIBODY ? 'text-neutral-500' : ''}`}
                  style={{ minWidth: TILE_PX }}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {manifest.percentiles.map((percentile) => (
              <tr key={percentile}>
                <th className="pr-1 text-left font-normal">{ordinal(percentile)}</th>
                {columns.map((column) => {
                  const nucleus = lookup.get(`${column.dilution}|${column.condition}|${percentile}`)
                  return (
                    <td key={`${column.dilution}|${column.condition}`} className="align-top">
                      {nucleus ? (
                        <button
                          type="button"
                          onClick={() => setSelected(nucleus.cell_id === selected ? null : nucleus.cell_id)}
                          className={`flex flex-col gap-px rounded outline-2 outline-offset-1 ${
                            nucleus.cell_id === selected ? 'outline outline-white' : 'hover:outline hover:outline-neutral-500'
                          }`}
                          aria-label={`${nucleus.plate} ${nucleus.well}, ${column.label}, ${ordinal(percentile)} percentile`}
                        >
                          {shown.map((ch) =>
                            nucleus.images[ch] ? (
                              <img
                                key={ch}
                                src={assetUrl(set, nucleus.images[ch])}
                                alt={`${CHANNEL_LABELS[ch]}, ${nucleus.cell_id}`}
                                width={TILE_PX}
                                height={TILE_PX}
                                loading="lazy"
                                className="block"
                              />
                            ) : null,
                          )}
                        </button>
                      ) : (
                        <div style={{ width: TILE_PX, height: TILE_PX }} />
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {shown.length > 1 && <p className="text-xs text-muted-foreground">Each tile is H2AX above 53BP1 for the same nucleus.</p>}

      {active && (
        <div className="flex flex-wrap gap-4 rounded-lg border p-3 text-sm">
          <div className="flex gap-2">
            {(manifest.plate_channels[active.plate] ?? []).map((ch) =>
              active.images[ch] ? (
                <figure key={ch} className="space-y-1">
                  <img
                    src={assetUrl(set, active.images[ch])}
                    alt={`${CHANNEL_LABELS[ch]}, ${active.cell_id}`}
                    width={manifest.tile_px}
                    height={manifest.tile_px}
                    className="block rounded"
                  />
                  <figcaption className="text-xs text-muted-foreground">{CHANNEL_LABELS[ch]}</figcaption>
                </figure>
              ) : null,
            )}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 self-start">
            <dt className="text-muted-foreground">Well</dt>
            <dd>
              {active.plate} {active.well}, field {active.field}
            </dd>
            <dt className="text-muted-foreground">Treatment</dt>
            <dd>
              {conditionLabel(active.condition)}
              {active.dilution === NO_ANTIBODY ? ', no antibody' : `, antibody ${active.dilution}`}
            </dd>
            <dt className="text-muted-foreground">Rank</dt>
            <dd>
              {ordinal(active.percentile)} percentile of {CHANNEL_LABELS[manifest.rank_channel[active.plate]]} intensity,
              among {active.group_size.toLocaleString()} nuclei
            </dd>
            {(manifest.plate_channels[active.plate] ?? []).map((ch) => (
              <div key={ch} className="contents">
                <dt className="text-muted-foreground">{CHANNEL_LABELS[ch]}</dt>
                <dd>
                  {active.measures[ch]?.foci ?? 'n/a'} foci · mean {formatRatio(active.measures[ch]?.mean_over_background)}{' '}
                  background
                </dd>
              </div>
            ))}
            <dt className="text-muted-foreground">Cell id</dt>
            <dd className="font-mono text-xs">{active.cell_id}</dd>
          </dl>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Each tile is the central 96 px (57 µm) of the nucleus crop, enlarged 2×. Cyan is the nucleus mask. White is 8× the
        median background of that channel on the plate, the same scale for every treatment
        {(manifest.plate_channels[plate] ?? [])
          .map((ch) => ` (${CHANNEL_LABELS[ch]} ${Math.round(manifest.white_points[plate]?.[ch] ?? 0)} counts)`)
          .join(',')}
        . Nuclei are chosen by rank of {CHANNEL_LABELS[manifest.rank_channel[plate]]} mean intensity, not by eye. Click a
        tile for its numbers.
      </p>
    </div>
  )
}
