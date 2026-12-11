/** One bar a reader can select in a chart (docs/CHART_INTERACTION_PLAN.md).

- Bulk RNA-seq and pathway charts: `dose` and `week`. Single-contrast studies
  such as KO vs WT have no dose (`dose: null`).
- Single-cell charts: `dose` (stored code: 0, A, B, C) and `phase` (G1, S, G2M).

Charts take `selected` and `onSelect` as optional props. Without them they
behave exactly as before, so the explorers do not change. */
export interface ChartMark {
  dose: string | null
  week?: number | null
  phase?: string | null
}

export function sameMark(a: ChartMark | null | undefined, b: ChartMark | null | undefined): boolean {
  if (!a || !b) return false
  return (a.dose ?? null) === (b.dose ?? null) && (a.week ?? null) === (b.week ?? null) && (a.phase ?? null) === (b.phase ?? null)
}

/** Outline for the selected bar. */
export const MARK_STROKE = { stroke: '#111827', strokeWidth: 2.5 }

/** Props every selectable chart accepts. */
export interface SelectableProps {
  selected?: ChartMark | null
  onSelect?: (mark: ChartMark) => void
}

/** The chart point under a clicked bar. Recharts hands Bar's onClick the
 * rectangle, whose `payload` is the data point. */
export function clickedPoint(item: unknown): Record<string, unknown> | null {
  if (!item || typeof item !== 'object') return null
  const payload = (item as { payload?: unknown }).payload
  return payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null
}

/** Tailwind class that gives the bars a pointer cursor when they can be clicked. */
export const CLICKABLE_BARS = '[&_.recharts-bar-rectangle]:cursor-pointer'
