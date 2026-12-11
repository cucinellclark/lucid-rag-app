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
import type { ScrnaGeneRow, ScrnaPathwayRow } from '@/lib/api'
import { SCRNA_DOSES, SCRNA_PHASES, scrnaDoseTick } from '@/lib/scrna'
import { CLICKABLE_BARS, MARK_STROKE, clickedPoint, sameMark, type SelectableProps } from '@/lib/chartMarks'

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

function StarLabel({
  viewBox,
  value,
  index,
  points,
  valueKey,
}: {
  viewBox?: unknown
  value?: string | number
  index?: number
  points: ChartPoint[]
  valueKey: string
}) {
  const stars = typeof value === 'string' ? value : ''
  if (!stars || !isBarBox(viewBox)) return null
  const point = index != null ? points[index] : undefined
  const amount = Number(point?.[valueKey] ?? 0)
  const x = viewBox.x + viewBox.width / 2
  const y = amount >= 0 ? viewBox.y - 4 : viewBox.y + viewBox.height + 12
  return (
    <text x={x} y={y} textAnchor="middle" fill="currentColor" fontSize={13} fontWeight={700}>
      {stars}
    </text>
  )
}

function formatTick(value: number): string {
  if (!Number.isFinite(value)) return ''
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

function formatValue(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return 'N/A'
  return value.toFixed(3)
}

function formatPadj(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return 'N/A'
  if (value === 0) return '0'
  if (value < 0.001) return value.toExponential(2)
  return value.toFixed(4)
}

function paddedDomain(values: number[]): [number, number] {
  let min = 0
  let max = 0
  values.forEach((value) => {
    if (!Number.isFinite(value)) return
    min = Math.min(min, value)
    max = Math.max(max, value)
  })
  const span = Math.max(max - min, 0.4)
  const pad = span * 0.18
  return [min - pad, max + pad]
}

function pathwayStar(padj: number | null): string {
  if (padj == null || !Number.isFinite(padj) || padj >= 0.05) return ''
  return '*'
}

function PhaseLegend({ mixedDoses }: { mixedDoses: boolean }) {
  return (
    <div className="space-y-1 text-xs text-muted-foreground text-center">
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1">
        {SCRNA_PHASES.map((phase) => (
          <span key={phase.id} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ backgroundColor: phase.color }} />
            {phase.label}
          </span>
        ))}
      </div>
      {mixedDoses && (
        <p>Doses 0, A, B, C are 0, 0.003, 0.03, and 0.3 Gy. There is no WT comparison at 3 or 6 Gy.</p>
      )}
    </div>
  )
}

export function ScrnaGeneChart({
  gene,
  rows,
  phases,
  selected,
  onSelect,
}: {
  gene: string
  rows: ScrnaGeneRow[]
  /** Phase ids to draw. Defaults to all three. */
  phases?: readonly string[]
} & SelectableProps) {
  const shownPhases = SCRNA_PHASES.filter((phase) => !phases || phases.includes(phase.id))
  const lookup = new Map<string, ScrnaGeneRow>()
  rows.forEach((row) => lookup.set(`${row.dose}|${row.phase}`, row))

  const chartData: ChartPoint[] = SCRNA_DOSES.map((dose) => {
    const point: ChartPoint = { dose, tick: scrnaDoseTick(dose) }
    SCRNA_PHASES.forEach((phase) => {
      const row = lookup.get(`${dose}|${phase.id}`)
      point[phase.id] = row?.avg_log2fc ?? null
      point[`${phase.id}_ko`] = row?.pct_ko ?? null
      point[`${phase.id}_wt`] = row?.pct_wt ?? null
    })
    return point
  })

  return (
    <div className={onSelect ? `space-y-2 ${CLICKABLE_BARS}` : 'space-y-2'}>
      <h3 className="text-center text-lg font-semibold">{gene} — avg log2 fold change by dose</h3>
      <ResponsiveContainer width="100%" height={420}>
        <BarChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis
            dataKey="tick"
            label={{ value: 'Dose', position: 'insideBottom', offset: -2 }}
            tick={{ fontSize: 12 }}
          />
          <YAxis
            label={{
              value: 'avg log2FC (higher in KO)',
              angle: -90,
              position: 'insideLeft',
              offset: 4,
              style: { textAnchor: 'middle' },
            }}
            width={64}
            tick={{ fontSize: 12 }}
            tickFormatter={formatTick}
          />
          <Tooltip
            content={({ payload, label }) => {
              if (!payload || payload.length === 0) return null
              const point = payload[0]?.payload as ChartPoint | undefined
              if (!point) return null
              return (
                <div className="rounded-md border bg-popover p-3 shadow-md text-sm">
                  <p className="font-medium mb-1">Dose {label}</p>
                  {shownPhases.map((phase) => {
                    const value = point[phase.id]
                    if (typeof value !== 'number') return null
                    const ko = point[`${phase.id}_ko`]
                    const wt = point[`${phase.id}_wt`]
                    return (
                      <p key={phase.id}>
                        {phase.label}: {formatValue(value)}
                        {' '}(pct KO {typeof ko === 'number' ? ko.toFixed(3) : 'N/A'},
                        pct WT {typeof wt === 'number' ? wt.toFixed(3) : 'N/A'})
                      </p>
                    )
                  })}
                </div>
              )
            }}
          />
          <ReferenceLine y={0} stroke="#666" strokeDasharray="3 3" />
          <ReferenceLine y={1} stroke="#999" strokeDasharray="6 3" strokeWidth={0.5} />
          <ReferenceLine y={-1} stroke="#999" strokeDasharray="6 3" strokeWidth={0.5} />
          {shownPhases.map((phase) => (
            <Bar
              key={phase.id}
              dataKey={phase.id}
              fill={phase.color}
              maxBarSize={36}
              onClick={onSelect ? (item) => {
                const dose = clickedPoint(item)?.dose
                if (typeof dose === 'string') onSelect({ dose, phase: phase.id })
              } : undefined}
            >
              {chartData.map((point, idx) => (
                <Cell key={idx} {...(sameMark(selected, { dose: String(point.dose), phase: phase.id }) ? MARK_STROKE : {})} />
              ))}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
      <PhaseLegend mixedDoses />
      <p className="text-xs text-muted-foreground text-center">
        Positive avg log2FC is higher in KO. Dashed lines at ±1. No significance stars:
        the adjusted p-value treats cells as replicates and is listed in Statistics.
      </p>
    </div>
  )
}

export function ScrnaPathwayDoseChart({
  label,
  rows,
  selected,
  onSelect,
}: { label: string; rows: ScrnaPathwayRow[] } & SelectableProps) {
  const lookup = new Map<string, ScrnaPathwayRow>()
  rows.forEach((row) => lookup.set(`${row.dose}|${row.phase}`, row))

  const chartData: ChartPoint[] = SCRNA_DOSES.map((dose) => {
    const point: ChartPoint = { dose, tick: scrnaDoseTick(dose) }
    SCRNA_PHASES.forEach((phase) => {
      const row = lookup.get(`${dose}|${phase.id}`)
      point[phase.id] = row?.nes ?? null
      point[`${phase.id}_padj`] = row?.padj ?? null
      point[`${phase.id}_stars`] = pathwayStar(row?.padj ?? null)
    })
    return point
  })

  const values = chartData.flatMap((point) =>
    SCRNA_PHASES.map((phase) => Number(point[phase.id])).filter((value) => Number.isFinite(value)),
  )

  return (
    <div className={onSelect ? `space-y-2 ${CLICKABLE_BARS}` : 'space-y-2'}>
      <h3 className="text-center text-base font-semibold leading-snug">{label} — NES by dose</h3>
      <ResponsiveContainer width="100%" height={420}>
        <BarChart data={chartData} margin={{ top: 28, right: 30, left: 20, bottom: 16 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis
            dataKey="tick"
            label={{ value: 'Dose', position: 'insideBottom', offset: -2 }}
            tick={{ fontSize: 12 }}
          />
          <YAxis
            label={{
              value: 'NES (higher in KO)',
              angle: -90,
              position: 'insideLeft',
              offset: 4,
              style: { textAnchor: 'middle' },
            }}
            width={56}
            tick={{ fontSize: 12 }}
            tickFormatter={formatTick}
            domain={paddedDomain(values)}
          />
          <Tooltip
            content={({ payload, label: tick }) => {
              if (!payload || payload.length === 0) return null
              const point = payload[0]?.payload as ChartPoint | undefined
              if (!point) return null
              return (
                <div className="rounded-md border bg-popover p-3 shadow-md text-sm">
                  <p className="font-medium mb-1">Dose {tick}</p>
                  {SCRNA_PHASES.map((phase) => {
                    const value = point[phase.id]
                    if (typeof value !== 'number') return null
                    const padj = point[`${phase.id}_padj`]
                    return (
                      <p key={phase.id}>
                        {phase.label}: NES {formatValue(value)}
                        {' '}(padj {formatPadj(typeof padj === 'number' ? padj : null)})
                      </p>
                    )
                  })}
                </div>
              )
            }}
          />
          <ReferenceLine y={0} stroke="#666" strokeDasharray="3 3" />
          {SCRNA_PHASES.map((phase) => (
            <Bar
              key={phase.id}
              dataKey={phase.id}
              fill={phase.color}
              maxBarSize={36}
              onClick={onSelect ? (item) => {
                const dose = clickedPoint(item)?.dose
                if (typeof dose === 'string') onSelect({ dose, phase: phase.id })
              } : undefined}
            >
              {chartData.map((point, idx) => (
                <Cell key={idx} {...(sameMark(selected, { dose: String(point.dose), phase: phase.id }) ? MARK_STROKE : {})} />
              ))}
              <LabelList
                dataKey={`${phase.id}_stars`}
                content={(props) => (
                  <StarLabel
                    viewBox={props.viewBox}
                    value={typeof props.value === 'string' ? props.value : undefined}
                    index={props.index}
                    points={chartData}
                    valueKey={phase.id}
                  />
                )}
              />
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
      <PhaseLegend mixedDoses />
      <p className="text-xs text-muted-foreground text-center">
        * is pathway adjusted p &lt; 0.05. It is not the cell-level Wilcoxon test.
      </p>
    </div>
  )
}

export function ScrnaAbcChart({ label, rows }: { label: string; rows: ScrnaPathwayRow[] }) {
  const lookup = new Map<string, ScrnaPathwayRow>()
  rows.forEach((row) => lookup.set(row.phase, row))

  const chartData: ChartPoint[] = SCRNA_PHASES.map((phase) => {
    const row = lookup.get(phase.id)
    return {
      phase: phase.label,
      phaseId: phase.id,
      nes: row?.nes ?? null,
      padj: row?.padj ?? null,
      stars: pathwayStar(row?.padj ?? null),
      color: phase.color,
    }
  })

  const values = chartData
    .map((point) => Number(point.nes))
    .filter((value) => Number.isFinite(value))

  return (
    <div className="space-y-2">
      <h3 className="text-center text-base font-semibold leading-snug">
        {label} — NES for A ∩ B ∩ C
      </h3>
      <ResponsiveContainer width="100%" height={420}>
        <BarChart data={chartData} margin={{ top: 28, right: 30, left: 20, bottom: 16 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis
            dataKey="phase"
            label={{ value: 'Phase', position: 'insideBottom', offset: -2 }}
            tick={{ fontSize: 12 }}
          />
          <YAxis
            label={{
              value: 'NES (higher in KO)',
              angle: -90,
              position: 'insideLeft',
              offset: 4,
              style: { textAnchor: 'middle' },
            }}
            width={56}
            tick={{ fontSize: 12 }}
            tickFormatter={formatTick}
            domain={paddedDomain(values)}
          />
          <Tooltip
            content={({ payload }) => {
              if (!payload || payload.length === 0) return null
              const point = payload[0]?.payload as ChartPoint | undefined
              if (!point) return null
              const nes = typeof point.nes === 'number' ? point.nes : null
              const padj = typeof point.padj === 'number' ? point.padj : null
              return (
                <div className="rounded-md border bg-popover p-3 shadow-md text-sm">
                  <p className="font-medium mb-1">{point.phase}</p>
                  <p>NES {formatValue(nes)}</p>
                  <p>padj {formatPadj(padj)}</p>
                </div>
              )
            }}
          />
          <ReferenceLine y={0} stroke="#666" strokeDasharray="3 3" />
          <Bar dataKey="nes" maxBarSize={72}>
            {chartData.map((point) => (
              <Cell key={String(point.phaseId)} fill={String(point.color)} />
            ))}
            <LabelList
              dataKey="stars"
              content={(props) => (
                <StarLabel
                  viewBox={props.viewBox}
                  value={typeof props.value === 'string' ? props.value : undefined}
                  index={props.index}
                  points={chartData}
                  valueKey="nes"
                />
              )}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <p className="text-xs text-muted-foreground text-center">
        One NES per phase, from the mean log2 fold change of genes tested at A, B, and C.
        * is pathway adjusted p &lt; 0.05, not the cell-level Wilcoxon test.
      </p>
    </div>
  )
}
