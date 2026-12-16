import { useState, type ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { doseColor } from '@/lib/doseRates'
import {
  CONTROL_CHECK,
  DEG_WEEKS,
  DOSE_CODES,
  HALLMARK_SNAPSHOTS,
  HALLMARK_WEEKS,
} from './data'

function ChartShell({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle: string
  children: ReactNode
}) {
  return (
    <section className="rounded-lg border bg-card p-4 text-card-foreground" aria-label={title}>
      <div className="mb-3">
        <h3 className="text-base font-semibold">{title}</h3>
        <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
      </div>
      {children}
    </section>
  )
}

function ToggleButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={active
        ? 'rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground'
        : 'rounded-md px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground'}
    >
      {children}
    </button>
  )
}

export function DegCountsChart() {
  const [view, setView] = useState<'dose' | 'total'>('dose')
  const data = DEG_WEEKS.map((row) => ({
    week: `W${row.week}`,
    total: row.total,
    ...row.counts,
  }))

  return (
    <ChartShell
      title="Differentially expressed genes by week"
      subtitle="Campaign 1 gene-contrast rows at FDR < 0.05 and |log2FC| ≥ 1; each irradiated dose is compared with its same-week d0 control."
    >
      <div className="mb-2 flex justify-end gap-1" role="group" aria-label="DEG chart view">
        <ToggleButton active={view === 'dose'} onClick={() => setView('dose')}>By dose</ToggleButton>
        <ToggleButton active={view === 'total'} onClick={() => setView('total')}>Weekly total</ToggleButton>
      </div>
      <div className="h-[340px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 20, right: 8, left: 0, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
            <XAxis dataKey="week" tick={{ fontSize: 12 }} tickLine={false} />
            <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={44} />
            <Tooltip cursor={{ fill: 'rgba(127,127,127,0.08)' }} />
            {view === 'dose' ? (
              <>
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {DOSE_CODES.map((dose, index) => (
                  <Bar
                    key={dose}
                    dataKey={dose}
                    stackId="dose"
                    name={dose}
                    fill={doseColor('rpe1_exp1', dose, index)}
                    isAnimationActive={false}
                  />
                ))}
              </>
            ) : (
              <Bar dataKey="total" name="All five doses" fill="#4e79a7" isAnimationActive={false}>
                <LabelList dataKey="total" position="top" style={{ fontSize: 11, fill: 'currentColor' }} />
              </Bar>
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Show the 45 counts</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-right tabular-nums">
            <thead>
              <tr className="border-b">
                <th className="px-2 py-1 text-left font-medium">Week</th>
                {DOSE_CODES.map((dose) => <th key={dose} className="px-2 py-1 font-medium">{dose}</th>)}
                <th className="px-2 py-1 font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {DEG_WEEKS.map((row) => (
                <tr key={row.week} className="border-b last:border-0">
                  <td className="px-2 py-1 text-left">W{row.week}</td>
                  {DOSE_CODES.map((dose) => <td key={dose} className="px-2 py-1">{row.counts[dose]}</td>)}
                  <td className="px-2 py-1 font-medium">{row.total.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </ChartShell>
  )
}

export function ControlCheckChart() {
  const data = CONTROL_CHECK.map((row) => ({
    week: `W${row.week}`,
    controlMedian: row.controlVsControlMedian,
    irradiatedMedian: row.irradiatedVsIrradiatedMedian,
  }))

  return (
    <ChartShell
      title="The week-4 shift is mainly in the controls"
      subtitle="Genes more than 2-fold from the relevant across-week median profile. This is a descriptive CPM check, not a new differential-expression test."
    >
      <div className="h-[300px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 24, right: 8, left: 0, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
            <XAxis dataKey="week" tick={{ fontSize: 12 }} tickLine={false} />
            <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={40} />
            <Tooltip cursor={{ fill: 'rgba(127,127,127,0.08)' }} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar
              dataKey="controlMedian"
              name="Week's controls vs control median"
              fill="#f28e2b"
              isAnimationActive={false}
            >
              <LabelList dataKey="controlMedian" position="top" style={{ fontSize: 12, fill: 'currentColor' }} />
            </Bar>
            <Bar
              dataKey="irradiatedMedian"
              name="Irradiated vs irradiated median"
              fill="#4e79a7"
              isAnimationActive={false}
            >
              <LabelList dataKey="irradiatedMedian" position="top" style={{ fontSize: 12, fill: 'currentColor' }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 overflow-x-auto text-xs">
        <table className="w-full border-collapse text-right tabular-nums">
          <thead>
            <tr className="border-b">
              <th className="px-2 py-1 text-left font-medium">Week</th>
              <th className="px-2 py-1 font-medium">Irradiated vs control</th>
              <th className="px-2 py-1 font-medium">Control vs control median</th>
              <th className="px-2 py-1 font-medium">Irradiated vs irradiated median</th>
            </tr>
          </thead>
          <tbody>
            {CONTROL_CHECK.map((row) => (
              <tr key={row.week} className="border-b last:border-0">
                <td className="px-2 py-1 text-left">W{row.week}</td>
                <td className="px-2 py-1">{row.irradiatedVsControl}</td>
                <td className="px-2 py-1">{row.controlVsControlMedian}</td>
                <td className="px-2 py-1">{row.irradiatedVsIrradiatedMedian}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ChartShell>
  )
}

function nesBackground(nes: number): string {
  const strength = Math.min(Math.abs(nes) / 3, 1)
  const alpha = 0.1 + strength * 0.55
  return nes >= 0
    ? `rgba(225, 29, 72, ${alpha})`
    : `rgba(37, 99, 235, ${alpha})`
}

export function HallmarkHeatmap() {
  const [selected, setSelected] = useState({ row: 0, column: 2 })
  const selectedPathway = HALLMARK_SNAPSHOTS[selected.row]
  const selectedWeek = HALLMARK_WEEKS[selected.column]
  const selectedNes = selectedPathway.nes[selected.column]
  const selectedFdr = selectedWeek === 4 ? selectedPathway.week4Fdr : undefined

  return (
    <ChartShell
      title="Selected Hallmark pathway snapshots"
      subtitle="Normalized enrichment scores for Campaign 1 radiation GSEA. Select a cell for its value. Red is positive enrichment; blue is negative."
    >
      <div className="overflow-x-auto">
        <div className="min-w-[30rem]">
          <div className="grid grid-cols-[minmax(9rem,1.5fr)_repeat(4,minmax(3.5rem,1fr))] gap-1">
            <div />
            {HALLMARK_WEEKS.map((week) => (
              <div key={week} className="pb-1 text-center text-xs font-medium text-muted-foreground">W{week}</div>
            ))}
            {HALLMARK_SNAPSHOTS.map((row, rowIndex) => (
              <div key={row.pathway} className="contents">
                <div className="flex items-center pr-2 text-xs font-medium">{row.pathway}</div>
                {row.nes.map((nes, columnIndex) => {
                  const active = selected.row === rowIndex && selected.column === columnIndex
                  return (
                    <button
                      key={HALLMARK_WEEKS[columnIndex]}
                      type="button"
                      title={`${row.pathway}, W${HALLMARK_WEEKS[columnIndex]}: NES ${nes.toFixed(3)}`}
                      aria-label={`${row.pathway}, week ${HALLMARK_WEEKS[columnIndex]}, NES ${nes.toFixed(3)}`}
                      aria-pressed={active}
                      onClick={() => setSelected({ row: rowIndex, column: columnIndex })}
                      className={`rounded border px-1 py-2 text-center text-xs font-semibold tabular-nums transition-shadow ${
                        Math.abs(nes) >= 2 ? 'text-white' : 'text-foreground'
                      } ${active ? 'ring-2 ring-primary ring-offset-1' : 'hover:ring-1 hover:ring-primary/60'}`}
                      style={{ backgroundColor: nesBackground(nes) }}
                    >
                      {nes > 0 ? '+' : ''}{nes.toFixed(3)}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-3 min-h-5 text-xs text-muted-foreground" aria-live="polite">
        <span className="font-medium text-foreground">{selectedPathway.pathway}, W{selectedWeek}:</span>{' '}
        NES {selectedNes > 0 ? '+' : ''}{selectedNes.toFixed(3)}
        {selectedFdr != null && `; FDR ${selectedFdr}`}
        {selectedWeek === 4 && selectedPathway.pathway === 'E2F Targets' && '; the positive sign reverses the usual cell-cycle pattern.'}
      </p>
    </ChartShell>
  )
}

