/** Well-level damage readout along the etoposide series, one line per dilution.

Each point is the median over replicate wells of a well value from
well_summary_raw.csv: the median foci count or intensity of the nuclei in
the well, or the fraction of its nuclei flagged pan-nuclear. Percent-DMSO
wells are not on this axis; the tooltip and table list every well.
*/

import { useState } from 'react'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Toggle, plateOptions } from './controls'
import {
  CHANNEL_LABELS,
  DOSE_SERIES,
  NO_ANTIBODY,
  ManifestStatus,
  conditionLabel,
  useManifest,
  type Channel,
  type Well,
} from './manifest'

type Metric = 'foci' | 'pan_nuclear' | 'mean_over_background' | 'jaccard'

const METRICS: { value: Metric; label: string; axis: string }[] = [
  { value: 'foci', label: 'Foci', axis: 'Median foci per nucleus' },
  { value: 'mean_over_background', label: 'Intensity', axis: 'Nuclear mean, × background' },
  { value: 'pan_nuclear', label: 'Pan-nuclear', axis: 'Fraction flagged pan-nuclear' },
  { value: 'jaccard', label: 'Overlap', axis: 'H2AX–53BP1 foci Jaccard' },
]

/** First three slots of the validated categorical order, then a neutral for no antibody. */
const SERIES = [
  { key: '1:50', label: 'Antibody 1:50', color: 'var(--cp-series-1)', dot: 'circle' },
  { key: '1:100', label: 'Antibody 1:100', color: 'var(--cp-series-2)', dot: 'square' },
  { key: '1:500', label: 'Antibody 1:500', color: 'var(--cp-series-3)', dot: 'diamond' },
  { key: NO_ANTIBODY, label: 'No antibody', color: 'var(--cp-neutral)', dot: 'circle' },
] as const

const PALETTE =
  '[--cp-series-1:#2a78d6] [--cp-series-2:#eb6834] [--cp-series-3:#1baf7a] [--cp-neutral:#8c8c8c] ' +
  'dark:[--cp-series-1:#3987e5] dark:[--cp-series-2:#d95926] dark:[--cp-series-3:#199e70] dark:[--cp-neutral:#7a7a7a]'

function wellValue(well: Well, metric: Metric, channel: Channel): number | null {
  if (metric === 'jaccard') return well.jaccard
  return well.measures[channel]?.[metric] ?? null
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function format(value: number | null | undefined, metric: Metric): string {
  if (typeof value !== 'number') return '–'
  if (metric === 'foci') return value.toFixed(value % 1 ? 1 : 0)
  return value.toFixed(2)
}

interface Props {
  set: string | undefined
  plate?: string
  metric?: string
}

function DotShape({ cx, cy, shape, color }: { cx?: number; cy?: number; shape: string; color: string }) {
  if (cx == null || cy == null) return null
  const ring = { stroke: 'var(--background)', strokeWidth: 2, fill: color }
  if (shape === 'square') return <rect x={cx - 4.5} y={cy - 4.5} width={9} height={9} rx={1.5} {...ring} />
  if (shape === 'diamond') return <path d={`M${cx},${cy - 6} L${cx + 6},${cy} L${cx},${cy + 6} L${cx - 6},${cy} Z`} {...ring} />
  return <circle cx={cx} cy={cy} r={5} {...ring} />
}

export default function DoseChart({ set, plate: initialPlate = 'P3', metric: initialMetric = 'foci' }: Props) {
  const { manifest, error } = useManifest(set)
  const [plate, setPlate] = useState(initialPlate)
  const [metric, setMetric] = useState<Metric>(
    METRICS.some((m) => m.value === initialMetric) ? (initialMetric as Metric) : 'foci',
  )
  const [channelChoice, setChannelChoice] = useState<Channel>('h2ax')

  if (!manifest) return <ManifestStatus error={error} />

  const plateChannels = manifest.plate_channels[plate] ?? []
  const channel = plateChannels.includes(channelChoice) ? channelChoice : plateChannels[0]
  const metricOptions = METRICS.filter((m) => m.value !== 'jaccard' || plateChannels.length > 1)
  const activeMetric = metricOptions.some((m) => m.value === metric) ? metric : 'foci'
  const axisLabel = METRICS.find((m) => m.value === activeMetric)!.axis

  const wells = manifest.wells.filter((w) => w.plate === plate)
  const groups = new Map<string, Well[]>()
  wells.forEach((w) => {
    const key = `${w.dilution}|${w.condition}`
    groups.set(key, [...(groups.get(key) ?? []), w])
  })
  const valuesOf = (dilution: string, condition: string) =>
    (groups.get(`${dilution}|${condition}`) ?? [])
      .map((w) => ({ well: w.well, value: wellValue(w, activeMetric, channel) }))
      .filter((item): item is { well: string; value: number } => typeof item.value === 'number')

  const series = SERIES.filter((s) => activeMetric !== 'jaccard' || s.key !== NO_ANTIBODY)
  const data = DOSE_SERIES.map((condition) => {
    const point: Record<string, unknown> = { condition, label: conditionLabel(condition) }
    series.forEach((s) => {
      point[s.key] = median(valuesOf(s.key, condition).map((item) => item.value))
    })
    return point
  })
  const tableConditions = manifest.conditions

  return (
    <div className={`space-y-3 ${PALETTE}`}>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Toggle label="Plate" options={plateOptions(manifest.plate_channels)} value={plate} onChange={setPlate} />
        {plateChannels.length > 1 && activeMetric !== 'jaccard' && (
          <Toggle<Channel>
            label="Marker"
            options={plateChannels.map((value) => ({ value, label: CHANNEL_LABELS[value] }))}
            value={channel}
            onChange={setChannelChoice}
          />
        )}
        <Toggle<Metric>
          label="Measure"
          options={metricOptions.map(({ value, label }) => ({ value, label }))}
          value={activeMetric}
          onChange={setMetric}
        />
      </div>

      <h3 className="text-sm font-semibold">
        {plate} {activeMetric === 'jaccard' ? 'H2AX–53BP1 overlap' : CHANNEL_LABELS[channel]}: {axisLabel.toLowerCase()}, by
        etoposide dose
      </h3>
      <ResponsiveContainer width="100%" height={320}>
        <LineChart data={data} margin={{ top: 8, right: 16, left: 8, bottom: 8 }}>
          <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.12} />
          <XAxis dataKey="label" tick={{ fontSize: 12, fill: 'currentColor' }} tickLine={false} stroke="currentColor" strokeOpacity={0.3} />
          <YAxis
            tick={{ fontSize: 12, fill: 'currentColor' }}
            tickLine={false}
            axisLine={false}
            width={56}
            label={{ value: axisLabel, angle: -90, position: 'insideLeft', style: { textAnchor: 'middle', fontSize: 12, fill: 'currentColor' } }}
          />
          <Tooltip
            cursor={{ stroke: 'currentColor', strokeOpacity: 0.2 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const point = payload[0].payload as { condition: string; label: string }
              return (
                <div className="rounded-md border bg-popover p-3 text-sm text-popover-foreground shadow-md">
                  <p className="mb-1 font-medium">{point.label} etoposide</p>
                  {series.map((s) => {
                    const items = valuesOf(s.key, point.condition)
                    return (
                      <p key={s.key} className="flex items-baseline gap-2">
                        <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} />
                        <span>
                          {s.label}: {format(median(items.map((i) => i.value)), activeMetric)}
                          <span className="text-muted-foreground">
                            {' '}
                            ({items.map((i) => `${i.well} ${format(i.value, activeMetric)}`).join(', ')})
                          </span>
                        </span>
                      </p>
                    )
                  })}
                </div>
              )
            }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {series.map((s) => (
            <Line
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={2}
              strokeDasharray={s.key === NO_ANTIBODY ? '4 3' : undefined}
              dot={(props: { cx?: number; cy?: number; index?: number }) => (
                <DotShape key={`${s.key}-${props.index}`} cx={props.cx} cy={props.cy} shape={s.dot} color={s.color} />
              )}
              activeDot={{ r: 6 }}
              isAnimationActive={false}
              connectNulls
            />
          ))}
        </LineChart>
      </ResponsiveContainer>

      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Table: every treatment, median over wells</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-1 pr-3 font-medium">Treatment</th>
                {series.map((s) => (
                  <th key={s.key} className="py-1 pr-3 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableConditions.map((condition) => (
                <tr key={condition} className="border-b last:border-0">
                  <td className="py-1 pr-3">{conditionLabel(condition)}</td>
                  {series.map((s) => {
                    const items = valuesOf(s.key, condition)
                    return (
                      <td key={s.key} className="py-1 pr-3 text-right tabular-nums">
                        {format(median(items.map((i) => i.value)), activeMetric)}
                        <span className="text-muted-foreground"> ({items.length})</span>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-muted-foreground">In parentheses: number of wells.</p>
        </div>
      </details>
    </div>
  )
}
