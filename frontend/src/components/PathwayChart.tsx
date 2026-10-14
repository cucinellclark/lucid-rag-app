import { useState } from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
  Cell,
  LabelList,
} from 'recharts'
import type { PathwayRow } from '@/lib/api'
import { compareDoses, doseColor, doseRateFor, doseRateLabel } from '@/lib/doseRates'

const SIG_UP = '#dc2626'
const SIG_DOWN = '#2563eb'

interface Props {
  rows: PathwayRow[]
  term: string
  datasetId: string
}

type ChartPoint = Record<string, number | string | null>

function significanceStars(fdr: number | null): string {
  if (fdr == null || !Number.isFinite(fdr)) return ''
  if (fdr < 0.001) return '***'
  if (fdr < 0.01) return '**'
  if (fdr < 0.05) return '*'
  return ''
}

/** Dose color, replaced by NES sign when FDR is at or below 0.05. No |NES| cutoff. */
function barFill(fdr: number | null, nes: number | null, seriesColor: string): string {
  if (fdr == null || !Number.isFinite(fdr) || fdr > 0.05) return seriesColor
  if (nes == null || !Number.isFinite(nes) || nes === 0) return seriesColor
  return nes > 0 ? SIG_UP : SIG_DOWN
}

function isBarBox(box: unknown): box is { x: number; y: number; width: number; height: number } {
  if (!box || typeof box !== 'object') return false
  const candidate = box as Record<string, unknown>
  return (
    typeof candidate.x === 'number' &&
    typeof candidate.y === 'number' &&
    typeof candidate.width === 'number' &&
    typeof candidate.height === 'number'
  )
}

function StarLabel({
  viewBox,
  value,
  index,
  points,
  nesKey,
}: {
  viewBox?: unknown
  value?: string | number
  index?: number
  points: ChartPoint[]
  nesKey: string
}) {
  const stars = typeof value === 'string' ? value : ''
  if (!stars || !isBarBox(viewBox)) return null
  const point = index != null ? points[index] : undefined
  const nes = Number(point?.[nesKey] ?? 0)
  const x = viewBox.x + viewBox.width / 2
  const y = nes >= 0 ? viewBox.y - 4 : viewBox.y + viewBox.height + 12
  return (
    <text x={x} y={y} textAnchor="middle" fill="currentColor" fontSize={12} fontWeight={600}>
      {stars}
    </text>
  )
}

function SignificanceToggle({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none shrink-0">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="accent-primary"
      />
      Significance
    </label>
  )
}

function starDomain(points: ChartPoint[], nesKeys: string[]): [number, number] {
  let min = 0
  let max = 0
  points.forEach((point) => {
    nesKeys.forEach((key) => {
      const nes = Number(point[key])
      if (!Number.isFinite(nes)) return
      min = Math.min(min, nes)
      max = Math.max(max, nes)
    })
  })
  const span = Math.max(max - min, 0.4)
  const pad = span * 0.16
  const lo = min - pad
  const hi = max + pad
  const step = niceStep(hi - lo)
  return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step]
}

function niceStep(span: number): number {
  const rough = span / 5
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)))
  const fraction = rough / magnitude
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10
  return nice * magnitude
}

function formatTick(value: number): string {
  if (!Number.isFinite(value)) return ''
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

function formatFdr(fdr: number | null): string {
  if (fdr == null || !Number.isFinite(fdr)) return 'N/A'
  if (fdr === 0) return '0'
  if (fdr < 0.001) return fdr.toExponential(2)
  return fdr.toFixed(4)
}

export default function PathwayChart({ rows, term, datasetId }: Props) {
  const [showStars, setShowStars] = useState(true)
  if (rows.length === 0) return null

  const doseSet = new Set<string>()
  rows.forEach((row) => { if (row.dose) doseSet.add(row.dose) })
  const doses = Array.from(doseSet).sort(compareDoses)

  const colors: Record<string, string> = {}
  doses.forEach((dose, index) => {
    colors[dose] = doseColor(datasetId, dose, index)
  })

  const weekMap = new Map<number, ChartPoint>()
  rows.forEach((row) => {
    if (row.week == null || row.dose == null) return
    if (!weekMap.has(row.week)) weekMap.set(row.week, {})
    const entry = weekMap.get(row.week)!
    entry[`${row.dose}_nes`] = row.nes
    entry[`${row.dose}_fdr`] = row.fdr
    entry[`${row.dose}_stars`] = significanceStars(row.fdr)
    entry[`${row.dose}_color`] = barFill(row.fdr, row.nes, colors[row.dose])
  })

  const chartData: ChartPoint[] = Array.from(weekMap.entries())
    .sort(([a], [b]) => a - b)
    .map(([week, values]) => ({ week, ...values }))

  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-3">
        <h3 className="flex-1 text-center text-base font-semibold leading-snug">
          {term} — NES by Week
        </h3>
        <SignificanceToggle checked={showStars} onChange={setShowStars} />
      </div>
      <ResponsiveContainer width="100%" height={420}>
        <BarChart
          data={chartData}
          margin={{ top: showStars ? 28 : 20, right: 30, left: 20, bottom: showStars ? 16 : 5 }}
        >
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis
            dataKey="week"
            label={{ value: 'Week', position: 'insideBottom', offset: -2 }}
            tick={{ fontSize: 12 }}
          />
          <YAxis
            label={{
              value: 'NES',
              angle: -90,
              position: 'insideLeft',
              offset: 10,
              style: { textAnchor: 'middle' },
            }}
            width={48}
            tick={{ fontSize: 12 }}
            tickFormatter={formatTick}
            domain={showStars ? starDomain(chartData, doses.map((dose) => `${dose}_nes`)) : undefined}
          />
          <Tooltip
            content={({ payload, label }) => {
              if (!payload || payload.length === 0) return null
              return (
                <div className="rounded-md border bg-popover p-3 shadow-md text-sm">
                  <p className="font-medium mb-1">Week {label}</p>
                  {payload.map((entry, idx) => {
                    const dose = String(entry.dataKey).replace(/_nes$/, '')
                    const point = entry.payload as ChartPoint
                    const nes = point[`${dose}_nes`]
                    const fdr = point[`${dose}_fdr`]
                    return (
                      <div key={idx} className="flex items-center gap-2">
                        <span
                          className="inline-block w-3 h-3 rounded-sm"
                          style={{ backgroundColor: colors[dose] }}
                        />
                        <span>
                          {doseRateLabel(datasetId, dose)}: NES {typeof nes === 'number' ? nes.toFixed(3) : 'N/A'}
                          {' '}(FDR {formatFdr(typeof fdr === 'number' ? fdr : null)})
                        </span>
                      </div>
                    )
                  })}
                </div>
              )
            }}
          />
          <ReferenceLine y={0} stroke="#666" strokeDasharray="3 3" />

          {doses.map((dose) => (
            <Bar
              key={dose}
              dataKey={`${dose}_nes`}
              fill={colors[dose]}
              name={`${dose}_nes`}
              maxBarSize={40}
            >
              {chartData.map((entry, idx) => (
                <Cell key={idx} fill={String(entry[`${dose}_color`] ?? colors[dose])} />
              ))}
              {showStars && (
                <LabelList
                  dataKey={`${dose}_stars`}
                  content={(props) => (
                    <StarLabel
                      viewBox={props.viewBox}
                      value={typeof props.value === 'string' ? props.value : undefined}
                      index={props.index}
                      points={chartData}
                      nesKey={`${dose}_nes`}
                    />
                  )}
                />
              )}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>

      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {doses.map((dose) => {
          const rate = doseRateFor(datasetId, dose)
          const code = rate.campaignCode ? `${rate.code} (${rate.campaignCode})` : rate.code
          return (
            <span key={dose} className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm" style={{ backgroundColor: colors[dose] }} />
              <span className="font-mono text-foreground">{code}</span>
              <span>predicted {rate.predictedMgyPerH}</span>
              <span>measured {rate.measuredMgyPerH} mGy/h</span>
            </span>
          )
        })}
      </div>
      <div className="text-xs text-muted-foreground text-center space-x-4">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ backgroundColor: SIG_UP }} />
          NES &gt; 0, FDR &le; 0.05
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ backgroundColor: SIG_DOWN }} />
          NES &lt; 0, FDR &le; 0.05
        </span>
        {showStars && <span>* FDR &lt; 0.05, ** &lt; 0.01, *** &lt; 0.001</span>}
      </div>
    </div>
  )
}
