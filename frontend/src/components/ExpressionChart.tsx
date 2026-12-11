import { useState } from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ErrorBar,
  ResponsiveContainer,
  Cell,
  LabelList,
} from 'recharts'
import type { ExpressionRow } from '@/lib/api'
import { compareDoses, doseColor, doseRateFor, doseRateLabel } from '@/lib/doseRates'
import { CLICKABLE_BARS, MARK_STROKE, clickedPoint, sameMark, type SelectableProps } from '@/lib/chartMarks'

// Significance colors
const SIG_COLORS = {
  up: '#dc2626',     // red — significant up
  down: '#2563eb',   // blue — significant down
  nominal: '#f59e0b', // amber — padj<=0.05 but |lfc|<1
  ns: '#9ca3af',     // gray — not significant
}

interface Props extends SelectableProps {
  rows: ExpressionRow[]
  gene: string
  datasetId: string
  xAxis: string
  grouping: string | null
}

function doseTooltipLabel(datasetId: string, dose: string): string {
  return doseRateLabel(datasetId, dose)
}

/** Conventional adjusted-p markers: * < 0.05, ** < 0.01, *** < 0.001. */
function significanceStars(padj: number | null): string {
  if (padj == null || !Number.isFinite(padj)) return ''
  if (padj < 0.001) return '***'
  if (padj < 0.01) return '**'
  if (padj < 0.05) return '*'
  return ''
}

type ChartPoint = Record<string, number | string | null>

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

/** Place asterisks just outside the error bar, above positive values and below negative ones. */
function StarLabel({
  viewBox,
  value,
  index,
  points,
  lfcKey,
  seKey,
}: {
  viewBox?: unknown
  value?: string | number
  index?: number
  points: ChartPoint[]
  lfcKey: string
  seKey: string
}) {
  const stars = typeof value === 'string' ? value : ''
  if (!stars || !isBarBox(viewBox)) return null
  const point = index != null ? points[index] : undefined
  const lfc = Number(point?.[lfcKey] ?? 0)
  const se = Math.abs(Number(point?.[seKey] ?? 0))
  const barHeight = Math.abs(viewBox.height)
  const pixelsPerUnit = Math.abs(lfc) > 0.05 ? barHeight / Math.abs(lfc) : 0
  const sePixels = pixelsPerUnit * se
  const x = viewBox.x + viewBox.width / 2
  const y = lfc >= 0
    ? viewBox.y - sePixels - 4
    : viewBox.y + viewBox.height + sePixels + 12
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
    <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none justify-self-end">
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

function starDomain(points: ChartPoint[], lfcKeys: string[], seKeys: string[]): [number, number] {
  let min = 0
  let max = 0
  points.forEach((point) => {
    lfcKeys.forEach((lfcKey, i) => {
      const lfc = Number(point[lfcKey] ?? 0)
      const se = Math.abs(Number(point[seKeys[i]] ?? 0))
      if (!Number.isFinite(lfc)) return
      min = Math.min(min, lfc - se)
      max = Math.max(max, lfc + se)
    })
  })
  const span = Math.max(max - min, 0.4)
  const pad = span * 0.16
  const lo = min - pad
  const hi = max + pad
  const step = niceStep(hi - lo)
  return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step]
}

/** Round an axis span to 1, 2, or 5 times a power of ten, then divide into about five ticks. */
function niceStep(span: number): number {
  const rough = span / 5
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)))
  const fraction = rough / magnitude
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10
  return nice * magnitude
}

function formatFoldTick(value: number): string {
  if (!Number.isFinite(value)) return ''
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

/** Get bar color based on significance and direction */
function getSigColor(padj: number | null, lfc: number | null): string {
  if (padj == null || padj > 0.05) return SIG_COLORS.ns
  if (lfc != null && Math.abs(lfc) >= 1) {
    return lfc > 0 ? SIG_COLORS.up : SIG_COLORS.down
  }
  return SIG_COLORS.nominal
}

/**
 * Simple bar chart for single-contrast datasets (e.g., KO vs WT).
 * One bar per week, colored by significance.
 */
function SingleContrastChart({
  rows,
  gene,
  xAxis,
  showStars,
  onToggleStars,
  selected,
  onSelect,
}: Omit<Props, 'grouping' | 'datasetId'> & { showStars: boolean; onToggleStars: (checked: boolean) => void }) {
  const xLabel = xAxis === 'week' ? 'Week' : 'Session'

  const chartData: ChartPoint[] = rows
    .filter((r) => r.week != null)
    .sort((a, b) => (a.week ?? 0) - (b.week ?? 0))
    .map((r) => ({
      week: r.week!,
      lfc: r.log2FoldChange,
      se: r.lfcSE,
      stars: significanceStars(r.padj),
      color: getSigColor(r.padj, r.log2FoldChange),
      padj: r.padj,
    }))

  return (
    <div className={onSelect ? `space-y-2 ${CLICKABLE_BARS}` : 'space-y-2'}>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <span />
        <h3 className="text-lg font-semibold text-center">{gene} — log2 Fold Change by {xLabel}</h3>
        <SignificanceToggle checked={showStars} onChange={onToggleStars} />
      </div>
      <ResponsiveContainer width="100%" height={420}>
        <BarChart
          data={chartData}
          margin={{ top: showStars ? 28 : 20, right: 30, left: 20, bottom: showStars ? 16 : 5 }}
        >
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis
            dataKey="week"
            label={{ value: xLabel, position: 'insideBottom', offset: -2 }}
            tick={{ fontSize: 12 }}
          />
          <YAxis
            label={{
              value: 'log2 Fold Change',
              angle: -90,
              position: 'insideLeft',
              offset: 10,
              style: { textAnchor: 'middle' },
            }}
            width={48}
            tick={{ fontSize: 12 }}
            tickFormatter={formatFoldTick}
            domain={showStars ? starDomain(chartData, ['lfc'], ['se']) : undefined}
          />
          <Tooltip
            content={({ payload, label }) => {
              if (!payload || payload.length === 0) return null
              const entry = payload[0]?.payload
              if (!entry) return null
              return (
                <div className="rounded-md border bg-popover p-3 shadow-md text-sm">
                  <p className="font-medium mb-1">{xLabel} {label}</p>
                  <p>log2FC: {entry.lfc != null ? entry.lfc.toFixed(3) : 'N/A'}</p>
                  <p>lfcSE: {entry.se != null ? entry.se.toFixed(3) : 'N/A'}</p>
                  <p>padj: {entry.padj != null ? (entry.padj < 0.001 ? entry.padj.toExponential(2) : entry.padj.toFixed(4)) : 'N/A'}</p>
                </div>
              )
            }}
          />
          <ReferenceLine y={0} stroke="#666" strokeDasharray="3 3" />
          <ReferenceLine y={1} stroke="#999" strokeDasharray="6 3" strokeWidth={0.5} />
          <ReferenceLine y={-1} stroke="#999" strokeDasharray="6 3" strokeWidth={0.5} />

          <Bar
            dataKey="lfc"
            maxBarSize={50}
            onClick={onSelect ? (item) => {
              const week = clickedPoint(item)?.week
              if (typeof week === 'number') onSelect({ dose: null, week })
            } : undefined}
          >
            <ErrorBar dataKey="se" width={4} strokeWidth={1.5} stroke="#666" />
            {chartData.map((entry, idx) => (
              <Cell
                key={idx}
                fill={String(entry.color)}
                {...(sameMark(selected, { dose: null, week: Number(entry.week) }) ? MARK_STROKE : {})}
              />
            ))}
            {showStars && (
              <LabelList
                dataKey="stars"
                content={(props) => (
                  <StarLabel
                    viewBox={props.viewBox}
                    value={typeof props.value === 'string' ? props.value : undefined}
                    index={props.index}
                    points={chartData}
                    lfcKey="lfc"
                    seKey="se"
                  />
                )}
              />
            )}
          </Bar>
        </BarChart>
      </ResponsiveContainer>

      {/* Significance legend */}
      <div className="text-xs text-muted-foreground text-center flex items-center justify-center gap-4 flex-wrap">
        <span>Dashed lines at log2FC = +/-1.</span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ backgroundColor: SIG_COLORS.up }} />
          Sig. up (padj&le;0.05, lfc&ge;1)
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ backgroundColor: SIG_COLORS.down }} />
          Sig. down (padj&le;0.05, lfc&le;-1)
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ backgroundColor: SIG_COLORS.nominal }} />
          Nominal (padj&le;0.05)
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ backgroundColor: SIG_COLORS.ns }} />
          NS
        </span>
        {showStars && <span>* padj &lt; 0.05, ** &lt; 0.01, *** &lt; 0.001</span>}
      </div>
    </div>
  )
}

/**
 * Grouped bar chart for dose-grouped datasets.
 * One group of bars per week, one bar per dose.
 */
function GroupedDoseChart({
  rows,
  gene,
  datasetId,
  xAxis,
  showStars,
  onToggleStars,
  selected,
  onSelect,
}: Omit<Props, 'grouping'> & { showStars: boolean; onToggleStars: (checked: boolean) => void }) {
  // Get unique doses in dose-rate order
  const doseSet = new Set<string>()
  rows.forEach((r) => { if (r.dose) doseSet.add(r.dose) })
  const doses = Array.from(doseSet).sort(compareDoses)

  const colors: Record<string, string> = {}
  doses.forEach((d, i) => {
    colors[d] = doseColor(datasetId, d, i)
  })

  // Build chart data: group by week, with one field per dose
  const weekMap = new Map<number, ChartPoint>()
  rows.forEach((r) => {
    if (r.week == null || r.dose == null) return
    if (!weekMap.has(r.week)) {
      weekMap.set(r.week, {})
    }
    const entry = weekMap.get(r.week)!
    entry[`${r.dose}_lfc`] = r.log2FoldChange
    entry[`${r.dose}_se`] = r.lfcSE
    entry[`${r.dose}_stars`] = significanceStars(r.padj)
  })

  const chartData: ChartPoint[] = Array.from(weekMap.entries())
    .sort(([a], [b]) => a - b)
    .map(([week, values]) => ({
      week,
      ...values,
    }))

  const xLabel = xAxis === 'week' ? 'Week' : 'Session'

  return (
    <div className={onSelect ? `space-y-2 ${CLICKABLE_BARS}` : 'space-y-2'}>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <span />
        <h3 className="text-lg font-semibold text-center">{gene} — log2 Fold Change by {xLabel}</h3>
        <SignificanceToggle checked={showStars} onChange={onToggleStars} />
      </div>
      <ResponsiveContainer width="100%" height={420}>
        <BarChart
          data={chartData}
          margin={{ top: showStars ? 28 : 20, right: 30, left: 20, bottom: showStars ? 16 : 5 }}
        >
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis
            dataKey="week"
            label={{ value: xLabel, position: 'insideBottom', offset: -2 }}
            tick={{ fontSize: 12 }}
          />
          <YAxis
            label={{
              value: 'log2 Fold Change',
              angle: -90,
              position: 'insideLeft',
              offset: 10,
              style: { textAnchor: 'middle' },
            }}
            width={48}
            tick={{ fontSize: 12 }}
            tickFormatter={formatFoldTick}
            domain={showStars ? starDomain(chartData, doses.map((d) => `${d}_lfc`), doses.map((d) => `${d}_se`)) : undefined}
          />
          <Tooltip
            content={({ payload, label }) => {
              if (!payload || payload.length === 0) return null
              return (
                <div className="rounded-md border bg-popover p-3 shadow-md text-sm">
                  <p className="font-medium mb-1">{xLabel} {label}</p>
                  {payload.map((entry, idx) => {
                    const dose = String(entry.dataKey).replace('_lfc', '')
                    return (
                      <div key={idx} className="flex items-center gap-2">
                        <span
                          className="inline-block w-3 h-3 rounded-sm"
                          style={{ backgroundColor: entry.color }}
                        />
                        <span>{doseTooltipLabel(datasetId, dose)}: {typeof entry.value === 'number' ? entry.value.toFixed(3) : 'N/A'}</span>
                      </div>
                    )
                  })}
                </div>
              )
            }}
          />
          <ReferenceLine y={0} stroke="#666" strokeDasharray="3 3" />
          <ReferenceLine y={1} stroke="#999" strokeDasharray="6 3" strokeWidth={0.5} />
          <ReferenceLine y={-1} stroke="#999" strokeDasharray="6 3" strokeWidth={0.5} />

          {doses.map((dose) => (
            <Bar
              key={dose}
              dataKey={`${dose}_lfc`}
              fill={colors[dose]}
              name={`${dose}_lfc`}
              maxBarSize={40}
              onClick={onSelect ? (item) => {
                const week = clickedPoint(item)?.week
                if (typeof week === 'number') onSelect({ dose, week })
              } : undefined}
            >
              {chartData.map((point, idx) => (
                <Cell key={idx} {...(sameMark(selected, { dose, week: Number(point.week) }) ? MARK_STROKE : {})} />
              ))}
              <ErrorBar
                dataKey={`${dose}_se`}
                width={4}
                strokeWidth={1.5}
                stroke={colors[dose]}
              />
              {showStars && (
                <LabelList
                  dataKey={`${dose}_stars`}
                  content={(props) => (
                    <StarLabel
                      viewBox={props.viewBox}
                      value={typeof props.value === 'string' ? props.value : undefined}
                      index={props.index}
                      points={chartData}
                      lfcKey={`${dose}_lfc`}
                      seKey={`${dose}_se`}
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
        <span>Dashed lines at log2FC = +/-1.</span>
        {showStars && <span>* padj &lt; 0.05, ** &lt; 0.01, *** &lt; 0.001</span>}
      </div>
    </div>
  )
}

export default function ExpressionChart({ rows, gene, datasetId, xAxis, grouping, selected, onSelect }: Props) {
  const [showStars, setShowStars] = useState(true)
  if (rows.length === 0) return null

  // Single-contrast datasets (no dose grouping) get significance-colored bars
  if (!grouping) {
    return (
      <SingleContrastChart
        rows={rows}
        gene={gene}
        xAxis={xAxis}
        showStars={showStars}
        onToggleStars={setShowStars}
        selected={selected}
        onSelect={onSelect}
      />
    )
  }

  // Multi-dose datasets get grouped bars colored by dose
  return (
    <GroupedDoseChart
      rows={rows}
      gene={gene}
      datasetId={datasetId}
      xAxis={xAxis}
      showStars={showStars}
      onToggleStars={setShowStars}
      selected={selected}
      onSelect={onSelect}
    />
  )
}
