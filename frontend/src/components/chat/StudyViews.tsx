/** Choosing between experiments in a chat chart, and seeing them all at once.

- StudyChips: a cell-type switch, then one chip per experiment with how many
  of its contrasts are significant. Replaces a wrapping row of long names that
  all looked alike.
- ViewSwitch: Bars | Heatmap | Table for the chart body.
- StudyHeatmaps: every experiment as a small dose-by-week heatmap on one shared
  colour scale, grouped by cell type. Clicking a tile picks the experiment;
  clicking a cell also selects that dose and week, the same selection the bar
  chart uses. */

import { useState, type KeyboardEvent } from 'react'
import { BarChart3, Grid3x3, Table2 } from 'lucide-react'
import { sameMark, type ChartMark } from '@/lib/chartMarks'
import { compareDoses, doseRateLabel } from '@/lib/doseRates'
import { cn } from '@/lib/utils'

export interface HeatCell {
  dose: string | null
  week: number | null
  value: number | null
  significant: boolean
}

export interface StudySummary {
  id: string
  name: string
  cellType: string | null
  cells: HeatCell[]
}

const significantCount = (s: StudySummary) => s.cells.filter((c) => c.significant).length

/** "RPE1 Experiment 4 — CDKN1A Knockout" -> "Exp 4 · KO" under an RPE1 heading. */
export function shortStudyName(name: string, cellType: string | null): string {
  let short = cellType && name.startsWith(cellType) ? name.slice(cellType.length) : name
  short = short
    .replace(/Experiment\s+/g, 'Exp ')
    .replace(/\s*—\s*/g, ' · ')
    .replace(/CDKN1A Knockout/g, 'KO')
    .replace(/Wild Type/g, 'WT')
    .trim()
  return short || name
}

/** Exp 1, Exp 2, Exp 3, Exp 4 · KO, …: by name, numbers compared as numbers. */
export function inStudyOrder(studies: StudySummary[]): StudySummary[] {
  return [...studies].sort((a, b) =>
    shortStudyName(a.name, a.cellType).localeCompare(shortStudyName(b.name, b.cellType), undefined, { numeric: true }),
  )
}

function cellTypesOf(studies: StudySummary[]): string[] {
  const seen: string[] = []
  studies.forEach((s) => {
    const type = s.cellType ?? 'Other'
    if (!seen.includes(type)) seen.push(type)
  })
  return seen
}

// ---------------------------------------------------------------------------
// Chips
// ---------------------------------------------------------------------------

export function StudyChips({
  studies,
  current,
  onPick,
}: {
  studies: StudySummary[]
  current: string | undefined
  onPick: (id: string) => void
}) {
  if (studies.length < 2) return null
  const types = cellTypesOf(studies)
  const currentStudy = studies.find((s) => s.id === current) ?? studies[0]
  const activeType = currentStudy.cellType ?? 'Other'
  const inType = inStudyOrder(studies.filter((s) => (s.cellType ?? 'Other') === activeType))

  // Left and right arrows move between the experiments of this cell type.
  const onKey = (e: KeyboardEvent, index: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = inType[(index + step + inType.length) % inType.length]
    onPick(next.id)
    const chips = (e.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLElement>('[role=tab]')
    chips?.[(index + step + inType.length) % inType.length]?.focus()
  }

  return (
    <div className="mb-2 space-y-1.5">
      {types.length > 1 && (
        <div className="inline-flex rounded-md border p-0.5 text-xs" role="group" aria-label="Cell type">
          {types.map((type) => {
            const members = inStudyOrder(studies.filter((s) => (s.cellType ?? 'Other') === type))
            const active = type === activeType
            return (
              <button
                key={type}
                type="button"
                aria-pressed={active}
                onClick={() => !active && onPick(members[0].id)}
                className={cn(
                  'rounded-sm px-2 py-0.5',
                  active ? 'bg-foreground font-medium text-background' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {type} <span className={active ? 'opacity-70' : 'opacity-60'}>{members.length}</span>
              </button>
            )
          })}
        </div>
      )}
      <div className="flex flex-wrap gap-1" role="tablist" aria-label={`${activeType} experiments`}>
        {inType.map((s, index) => {
          const selected = s.id === currentStudy.id
          const sig = significantCount(s)
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onPick(s.id)}
              onKeyDown={(e) => onKey(e, index)}
              title={`${s.name}: ${sig} of ${s.cells.length} contrasts significant`}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs',
                selected ? 'border-foreground bg-foreground text-background' : 'text-muted-foreground hover:text-foreground',
                !selected && sig === 0 && 'opacity-60',
              )}
            >
              {shortStudyName(s.name, s.cellType)}
              <span
                className={cn(
                  'rounded-full px-1 text-[10px] tabular-nums',
                  selected ? 'bg-background/20' : sig ? 'bg-muted text-foreground' : 'bg-muted',
                )}
              >
                {sig}
              </span>
            </button>
          )
        })}
      </div>
      <p className="text-[11px] text-muted-foreground">Numbers are significant contrasts (dose × week) in each experiment.</p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// View switch
// ---------------------------------------------------------------------------

export type ChartViewMode = 'bars' | 'heatmap' | 'table'

const VIEW_KEY = 'lucid.chartView'
const VIEWS: { id: ChartViewMode; label: string; icon: typeof BarChart3 }[] = [
  { id: 'bars', label: 'Bars', icon: BarChart3 },
  { id: 'heatmap', label: 'Heatmap', icon: Grid3x3 },
  { id: 'table', label: 'Table', icon: Table2 },
]

/** The view picked last, kept across charts and visits. */
export function useChartView(): [ChartViewMode, (mode: ChartViewMode) => void] {
  const [mode, setMode] = useState<ChartViewMode>(() => {
    const saved = localStorage.getItem(VIEW_KEY)
    return saved === 'heatmap' || saved === 'table' ? saved : 'bars'
  })
  return [
    mode,
    (next) => {
      setMode(next)
      localStorage.setItem(VIEW_KEY, next)
    },
  ]
}

export function ViewSwitch({ mode, onChange }: { mode: ChartViewMode; onChange: (mode: ChartViewMode) => void }) {
  return (
    <div className="inline-flex rounded-md border p-0.5 text-xs" role="group" aria-label="View">
      {VIEWS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={mode === id}
          onClick={() => onChange(id)}
          className={cn(
            'inline-flex items-center gap-1 rounded-sm px-2 py-0.5',
            mode === id ? 'bg-foreground font-medium text-background' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <Icon className="h-3 w-3" /> {label}
        </button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Heatmaps
// ---------------------------------------------------------------------------

const UP = '#dc2626'
const DOWN = '#2563eb'

/** Up is red, down is blue, zero is the neutral surface, in light and dark.
 * The ramp is a square root, not a line: most values sit well below the one or
 * two largest, and on a linear ramp they all look the same pale tint. The
 * legend swatches use this function too, so it shows the real ramp. */
function heatColor(value: number, max: number): string {
  const share = Math.round(Math.sqrt(Math.min(1, Math.abs(value) / max)) * 100)
  return `color-mix(in srgb, ${value >= 0 ? UP : DOWN} ${share}%, var(--muted))`
}

/** One scale for every study: the largest |value|, rounded up to a half. */
function sharedMax(studies: StudySummary[]): number {
  let max = 0
  studies.forEach((s) => s.cells.forEach((c) => c.value != null && (max = Math.max(max, Math.abs(c.value)))))
  return Math.max(1, Math.ceil(max * 2) / 2)
}

function Tile({
  study,
  max,
  selected,
  mark,
  valueLabel,
  onPick,
  onHover,
}: {
  study: StudySummary
  max: number
  selected: boolean
  mark: ChartMark | null
  valueLabel: string
  onPick: (id: string, mark: ChartMark | null) => void
  onHover: (text: string | null) => void
}) {
  const doses = [...new Set(study.cells.map((c) => c.dose ?? ''))].sort(compareDoses).reverse() // highest on top
  const weeks = [...new Set(study.cells.map((c) => c.week ?? 0))].sort((a, b) => a - b)
  const at = new Map(study.cells.map((c) => [`${c.dose ?? ''}|${c.week ?? 0}`, c]))
  const sig = significantCount(study)

  return (
    <div className={cn('rounded-md border p-2', selected ? 'border-foreground ring-1 ring-foreground' : 'hover:border-foreground/40')}>
      <button type="button" onClick={() => onPick(study.id, null)} className="block w-full text-left" title={study.name}>
        <div className="truncate text-xs font-medium">{shortStudyName(study.name, study.cellType)}</div>
        <div className="mb-1.5 text-[11px] text-muted-foreground">
          {sig} of {study.cells.length} significant
        </div>
      </button>
      <div className="grid gap-px" style={{ gridTemplateColumns: `repeat(${weeks.length}, 14px)` }} role="group" aria-label={`${study.name} by dose and week`}>
        {doses.map((dose) =>
          weeks.map((week) => {
            const cell = at.get(`${dose}|${week}`)
            if (!cell || cell.value == null) return <span key={`${dose}|${week}`} className="h-[11px] w-[14px]" />
            const cellMark: ChartMark = { dose: cell.dose, week: cell.week }
            const isMarked = selected && sameMark(mark, cellMark)
            const label = `${cell.dose ? `${doseRateLabel(study.id, cell.dose)} · ` : ''}week ${week} · ${valueLabel} ${cell.value.toFixed(2)} · ${cell.significant ? 'significant' : 'not significant'}`
            return (
              <button
                key={`${dose}|${week}`}
                type="button"
                tabIndex={-1}
                aria-label={label}
                onClick={() => onPick(study.id, cellMark)}
                onMouseEnter={() => onHover(`${study.name} · ${label}`)}
                onMouseLeave={() => onHover(null)}
                className={cn('flex h-[11px] w-[14px] items-center justify-center', isMarked && 'outline outline-2 outline-foreground')}
              >
                {/* Size carries significance as well as the legend: small = not significant. */}
                <span
                  style={{ background: heatColor(cell.value, max) }}
                  className={cell.significant ? 'h-[11px] w-[14px]' : 'h-[5px] w-[7px]'}
                />
              </button>
            )
          }),
        )}
      </div>
    </div>
  )
}

export function StudyHeatmaps({
  studies,
  current,
  mark,
  valueLabel,
  onPick,
}: {
  studies: StudySummary[]
  current: string | undefined
  /** The selected dose and week in the current study. */
  mark: ChartMark | null
  /** "log2FC" or "NES". */
  valueLabel: string
  /** A tile click picks the study (mark null); a cell click also selects it. */
  onPick: (id: string, mark: ChartMark | null) => void
}) {
  const [hover, setHover] = useState<string | null>(null)
  const max = sharedMax(studies)
  const steps = [-1, -0.5, -0.2, 0, 0.2, 0.5, 1]

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex items-end gap-px">
            {steps.map((s) => (
              <span key={s} className="flex flex-col items-center">
                <span className="inline-block h-2.5 w-6" style={{ background: heatColor(s * max, max) }} />
                <span className="text-[10px] tabular-nums">{s > 0 ? '+' : ''}{Number((s * max).toFixed(1))}</span>
              </span>
            ))}
          </span>
          {valueLabel}, one scale for all
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-[11px] w-[14px] bg-muted-foreground" /> significant
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-flex h-[11px] w-[14px] items-center justify-center">
            <span className="h-[5px] w-[7px] bg-muted-foreground" />
          </span>
          not significant
        </span>
        <span>rows: dose, highest on top · columns: week</span>
      </div>
      {cellTypesOf(studies).map((type) => (
        <div key={type}>
          <div className="mb-1 text-[11px] font-medium text-muted-foreground">{type}</div>
          <div className="grid items-start gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
            {inStudyOrder(studies.filter((s) => (s.cellType ?? 'Other') === type)).map((s) => (
                <Tile
                  key={s.id}
                  study={s}
                  max={max}
                  selected={s.id === current}
                  mark={mark}
                  valueLabel={valueLabel}
                  onPick={onPick}
                  onHover={setHover}
                />
              ))}
          </div>
        </div>
      ))}
      <p className="min-h-4 text-[11px] text-muted-foreground">{hover ?? 'Hover a cell for its value. Click a cell to select it; click a name to pick that experiment.'}</p>
    </div>
  )
}
