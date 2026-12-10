import { useEffect, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type LabelProps,
  type XAxisTickContentProps,
} from 'recharts'
import type { MissingLibrary, MutationLibrary } from '@/lib/api'
import { doseRateFor } from '@/lib/doseRates'
import {
  INDEL_COLOR,
  SNP_COLOR,
  dosesInExperiment,
  doseDeliveryNote,
  mutationDatasetId,
  mutationDoseLabel,
  mutationPanels,
  sharedMutationMax,
  type ChartPanel,
  type ChartSlot,
} from '@/lib/mutations'

/** Up to about six round ticks (steps of 1, 2 or 5 x 10^n, at least 1:
 * counts are whole numbers) from 0 up to `max`. */
function yTicks(max: number): number[] {
  if (!(max > 0)) return [0]
  const rough = Math.max(1, max / 6)
  const pow = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? 10 * pow
  const ticks: number[] = []
  for (let v = 0; v <= max + 1e-9; v += step) ticks.push(Math.round(v))
  return ticks
}

interface ChartRow {
  key: string
  tick: string
  snp: number | null
  indel: number | null
  probe: number | null
  slot: ChartSlot
}

function rowsFor(panel: ChartPanel, yMax: number): ChartRow[] {
  return panel.slots.map((slot) => ({
    key: slot.key,
    tick: slot.tick,
    snp: slot.library ? slot.library.n_snp : null,
    indel: slot.library ? slot.library.n_indel : null,
    probe: slot.kind === 'missing' ? yMax : null,
    slot,
  }))
}

function coordinate(value: number | string | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function MissingLabel({ x, y, width, height, index, rows }: LabelProps & { rows: ChartRow[] }) {
  const row = index != null ? rows[index] : undefined
  const left = coordinate(x)
  const top = coordinate(y)
  const boxWidth = coordinate(width)
  const boxHeight = coordinate(height)
  if (!row || row.slot.kind !== 'missing' || left == null || top == null || boxWidth == null || boxHeight == null) {
    return <g />
  }
  const cx = left + boxWidth / 2
  const cy = top + boxHeight - 36
  return (
    <text
      x={cx}
      y={cy}
      textAnchor="middle"
      fill="#666666"
      fontSize={10}
      transform={`rotate(-90 ${cx} ${cy})`}
    >
      missing
    </text>
  )
}

function DoseTick({ x, y, payload }: XAxisTickContentProps) {
  const label = payload?.value == null ? '' : String(payload.value)
  const left = coordinate(x)
  const top = coordinate(y)
  if (!label || left == null || top == null) return <g />
  const lines = label.split('\n')
  return (
    <g transform={`translate(${left},${top})`}>
      {lines.map((line, index) => (
        <text key={index} y={12 + index * 12} textAnchor="middle" fill="currentColor" fontSize={11}>
          {line}
        </text>
      ))}
    </g>
  )
}

function MutationTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload?: ChartRow }>
}) {
  const row = payload?.[0]?.payload
  if (!active || !row || row.slot.kind === 'gap') return null
  if (row.slot.kind === 'missing' && row.slot.missing) {
    const item = row.slot.missing
    return (
      <div className="rounded-md border bg-popover p-3 shadow-md text-sm max-w-xs">
        <p className="font-medium">{item.sample}</p>
        <p className="mt-1">{mutationDoseLabel(item.experiment, item.dose)}</p>
        <p>Week {item.week}</p>
        <p className="mt-1 text-muted-foreground">{item.reason}</p>
      </div>
    )
  }
  const library = row.slot.library
  if (!library) return null
  const total = library.n_snp + library.n_indel
  return (
    <div className="rounded-md border bg-popover p-3 shadow-md text-sm max-w-xs space-y-0.5">
      <p className="font-medium">{library.sample}</p>
      <p>{mutationDoseLabel(library.experiment, library.dose)}</p>
      <p>
        Week {library.week}
        {library.replicate ? ` ${library.replicate}` : ''}
        {' · '}
        {library.genotype}
      </p>
      {library.contaminated && (
        <p className="text-muted-foreground">
          Filename genotype is wild type. The nick is knockout, so this library was called against knockout d0.
        </p>
      )}
      <p>SNP {library.n_snp.toLocaleString()} · indel {library.n_indel.toLocaleString()} · bar {total.toLocaleString()}</p>
      <p>Large indel {library.n_large_indel.toLocaleString()}, already inside the indel count</p>
      <p>SV kept {library.n_bnd_final.toLocaleString()} · SV filtered {library.n_bnd_filtered.toLocaleString()}</p>
      <p>
        Median VAF {library.median_vaf == null ? '—' : library.median_vaf.toFixed(3)}
        {' · '}
        median depth {library.median_dp == null ? '—' : library.median_dp.toFixed(1)}
      </p>
    </div>
  )
}

function DoseLegend({ experiment, doses }: { experiment: number; doses: string[] }) {
  const datasetId = mutationDatasetId(experiment)
  return (
    <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {doses.map((dose) => {
        const rate = doseRateFor(datasetId, dose)
        const code = rate.campaignCode ? `${rate.code} (${rate.campaignCode})` : rate.code
        const note = doseDeliveryNote(experiment, dose)
        return (
          <span key={dose} className="whitespace-nowrap">
            <span className="font-mono text-foreground">{code}</span>
            {' '}pred {rate.predictedMgyPerH} · meas {rate.measuredMgyPerH} mGy/h
            {note ? ` · ${note}` : ''}
          </span>
        )
      })}
    </div>
  )
}

function WeekLabels({ panel, axisWidth }: { panel: ChartPanel; axisWidth: number }) {
  if (!panel.showWeekLabels) return null
  return (
    <div className="flex text-[11px] text-muted-foreground" style={{ marginLeft: axisWidth, marginRight: 8 }}>
      {panel.groups.map((group) => (
        <div key={group.key} style={{ flex: group.slots.length }} className="text-center truncate">
          {group.label}
        </div>
      ))}
    </div>
  )
}

function MutationPanel({
  panel,
  yMax,
  showYAxis,
  libraries,
}: {
  panel: ChartPanel
  yMax: number
  showYAxis: boolean
  libraries: MutationLibrary[]
}) {
  const data = rowsFor(panel, yMax)
  const tickLines = Math.max(...data.map((row) => row.tick.split('\n').length), 1)
  const axisWidth = showYAxis ? 52 : 4
  const doses = dosesInExperiment(libraries, panel.experiment)

  return (
    <div className="min-w-0">
      <h3 className="text-center text-sm font-medium mb-1">{panel.title}</h3>
      <ResponsiveContainer width="100%" height={panel.experiment === 4 ? 320 : 280}>
        <BarChart
          data={data}
          margin={{ top: 8, right: 8, left: showYAxis ? 8 : 0, bottom: tickLines > 1 ? 28 : 8 }}
          barCategoryGap="18%"
        >
          <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.35} />
          <XAxis
            dataKey="tick"
            interval={0}
            tickLine={false}
            axisLine={{ stroke: '#666' }}
            tick={DoseTick}
            height={tickLines > 1 ? 40 : 28}
            label={panel.xAxisLabel
              ? { value: panel.xAxisLabel, position: 'insideBottom', offset: -2, fontSize: 12 }
              : undefined}
          />
          <YAxis
            domain={[0, yMax]}
            ticks={yTicks(yMax)}
            hide={!showYAxis}
            width={showYAxis ? 44 : 0}
            tick={{ fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            label={showYAxis
              ? {
                  value: 'Mutations',
                  angle: -90,
                  position: 'insideLeft',
                  offset: 4,
                  style: { textAnchor: 'middle', fontSize: 12 },
                }
              : undefined}
          />
          <Tooltip content={<MutationTooltip />} cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
          <Bar dataKey="probe" fill="transparent" stroke="none" isAnimationActive={false} legendType="none">
            <LabelList content={(props) => <MissingLabel {...props} rows={data} />} />
          </Bar>
          <Bar dataKey="snp" stackId="count" isAnimationActive={false} maxBarSize={36}>
            {data.map((row) => (
              <Cell
                key={row.key}
                fill={row.slot.library?.contaminated ? 'url(#mut-snp-hatch)' : SNP_COLOR}
                stroke={row.slot.library ? '#111' : 'none'}
                strokeWidth={0.5}
              />
            ))}
          </Bar>
          <Bar dataKey="indel" stackId="count" isAnimationActive={false} maxBarSize={36}>
            {data.map((row) => (
              <Cell
                key={row.key}
                fill={row.slot.library?.contaminated ? 'url(#mut-indel-hatch)' : INDEL_COLOR}
                stroke={row.slot.library ? '#111' : 'none'}
                strokeWidth={0.5}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <WeekLabels panel={panel} axisWidth={axisWidth} />
      <div className="mt-2">
        <DoseLegend experiment={panel.experiment} doses={doses} />
      </div>
    </div>
  )
}

function useWideRow(): boolean {
  const [wide, setWide] = useState(true)
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1280px)')
    const apply = () => setWide(query.matches)
    apply()
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [])
  return wide
}

export default function MutationChart({
  libraries,
  missing,
}: {
  libraries: MutationLibrary[]
  missing: MissingLibrary[]
}) {
  const panels = mutationPanels(libraries, missing)
  const wide = useWideRow()
  const [first, second, third, fourth] = panels
  // One scale for all panels compares experiments; one per panel shows the
  // small counts in the low panels, which the shared scale flattens.
  const [shared, setShared] = useState(true)
  const sharedMax = sharedMutationMax(libraries)
  const yMaxFor = (panel: ChartPanel) =>
    shared ? sharedMax : sharedMutationMax(libraries.filter((row) => row.experiment === panel.experiment)) || sharedMax
  // With one scale, the row's inner panels can drop their repeated axis.
  const innerAxis = !shared || !wide

  return (
    <div className="space-y-3">
      <svg className="absolute h-0 w-0" aria-hidden="true">
        <defs>
          <pattern id="mut-snp-hatch" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
            <rect width="6" height="6" fill={SNP_COLOR} />
            <line x1="0" y1="0" x2="0" y2="6" stroke="#111" strokeWidth="1.4" />
          </pattern>
          <pattern id="mut-indel-hatch" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
            <rect width="6" height="6" fill={INDEL_COLOR} />
            <line x1="0" y1="0" x2="0" y2="6" stroke="#111" strokeWidth="1.4" />
          </pattern>
          <pattern id="mut-legend-hatch" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="#ffffff" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="#111" strokeWidth="1.4" />
          </pattern>
        </defs>
      </svg>

      <div className="flex flex-wrap items-center justify-center gap-4 text-sm">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 border border-black" style={{ backgroundColor: SNP_COLOR }} />
          SNP
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 border border-black" style={{ backgroundColor: INDEL_COLOR }} />
          Indel
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg className="h-3 w-3 border border-black" aria-hidden="true">
            <rect width="12" height="12" fill="url(#mut-legend-hatch)" />
          </svg>
          Contaminated
        </span>
      </div>

      <h2 className="text-center text-lg font-semibold">Low-frequency mutations by week</h2>

      <div className="flex justify-center">
        <div className="inline-flex rounded-md border border-input p-0.5 text-xs" role="group" aria-label="Y axis">
          {([
            [true, 'Same scale for all'],
            [false, 'Fit each experiment'],
          ] as const).map(([value, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={shared === value}
              onClick={() => setShared(value)}
              className={
                shared === value
                  ? 'rounded-sm bg-primary px-2.5 py-1 font-medium text-primary-foreground'
                  : 'rounded-sm px-2.5 py-1 text-muted-foreground hover:text-foreground'
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.2fr_1.05fr_2.5fr] xl:items-start">
        <MutationPanel panel={first} yMax={yMaxFor(first)} showYAxis libraries={libraries} />
        <MutationPanel panel={second} yMax={yMaxFor(second)} showYAxis={innerAxis} libraries={libraries} />
        <MutationPanel panel={third} yMax={yMaxFor(third)} showYAxis={innerAxis} libraries={libraries} />
      </div>
      <MutationPanel panel={fourth} yMax={yMaxFor(fourth)} showYAxis libraries={libraries} />
    </div>
  )
}
