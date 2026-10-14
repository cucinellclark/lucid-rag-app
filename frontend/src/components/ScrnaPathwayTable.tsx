import { useMemo, useState } from 'react'
import type { ScrnaPathwayRow } from '@/lib/api'
import { scrnaDoseRank, scrnaPhaseLabel, scrnaPhaseRank } from '@/lib/scrna'

interface Props {
  pathway: string
  rows: ScrnaPathwayRow[]
  abc: boolean
}

type SortKey = 'phase' | 'dose' | 'nes' | 'padj'
type SortDir = 'asc' | 'desc'

function formatNes(value: number | null): string {
  if (value == null) return '-'
  return value.toFixed(4)
}

function formatPadj(value: number | null): string {
  if (value == null) return '-'
  if (value === 0) return '0'
  if (value < 0.001) return value.toExponential(2)
  return value.toFixed(4)
}

export default function ScrnaPathwayTable({ pathway, rows, abc }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>('nes')
  const [sortDir, setSortDir] = useState<SortDir>('desc')

  const sortedRows = useMemo(() => {
    const arr = [...rows]
    arr.sort((a, b) => {
      let cmp = 0
      if (sortKey === 'phase') cmp = scrnaPhaseRank(a.phase) - scrnaPhaseRank(b.phase)
      else if (sortKey === 'dose') cmp = scrnaDoseRank(a.dose) - scrnaDoseRank(b.dose)
      else {
        const av = a[sortKey]
        const bv = b[sortKey]
        if (av == null && bv == null) cmp = 0
        else if (av == null) cmp = 1
        else if (bv == null) cmp = -1
        else cmp = av - bv
      }
      const directed = sortDir === 'asc' ? cmp : -cmp
      if (directed !== 0) return directed
      const phase = scrnaPhaseRank(a.phase) - scrnaPhaseRank(b.phase)
      if (phase !== 0) return phase
      return scrnaDoseRank(a.dose) - scrnaDoseRank(b.dose)
    })
    return arr
  }, [rows, sortKey, sortDir])

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir(key === 'nes' || key === 'padj' ? 'desc' : 'asc')
    }
  }

  const sortIcon = (key: SortKey) => {
    if (sortKey !== key) return ' \u2195'
    return sortDir === 'asc' ? ' \u2191' : ' \u2193'
  }

  const columns: [SortKey, string][] = abc
    ? [['phase', 'Phase'], ['nes', 'NES'], ['padj', 'Adjusted p']]
    : [['phase', 'Phase'], ['dose', 'Dose'], ['nes', 'NES'], ['padj', 'Adjusted p']]

  const downloadCsv = () => {
    const headers = abc
      ? ['phase', 'NES', 'padj']
      : ['phase', 'dose', 'NES', 'padj']
    const csvRows = sortedRows.map((row) => {
      const cells = abc
        ? [row.phase, row.nes ?? '', row.padj ?? '']
        : [row.phase, row.dose, row.nes ?? '', row.padj ?? '']
      return cells.join(',')
    })
    const csv = [headers.join(','), ...csvRows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${pathway}_scrna_pathway.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-end">
        <button
          onClick={downloadCsv}
          className="rounded-md border border-input bg-background px-3 py-1.5 text-xs
                     font-medium hover:bg-accent hover:text-accent-foreground transition-colors"
        >
          Download CSV
        </button>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              {columns.map(([key, label]) => (
                <th
                  key={key}
                  onClick={() => toggleSort(key)}
                  className="px-3 py-2 text-left font-medium text-muted-foreground cursor-pointer
                             hover:text-foreground select-none whitespace-nowrap"
                >
                  {label}{sortIcon(key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((row) => (
              <tr
                key={`${row.dose}-${row.phase}`}
                className="border-b last:border-0 hover:bg-muted/30 transition-colors"
              >
                <td className="px-3 py-1.5">{scrnaPhaseLabel(row.phase)}</td>
                {!abc && <td className="px-3 py-1.5 font-mono">{row.dose}</td>}
                <td className="px-3 py-1.5 tabular-nums font-medium">{formatNes(row.nes)}</td>
                <td className="px-3 py-1.5 tabular-nums">{formatPadj(row.padj)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-muted-foreground">
        Positive NES is higher in KO. A star on the chart marks pathway adjusted p &lt; 0.05.
        That test does not use the cell-level Wilcoxon p-values.
        {abc
          ? ' This table is one score per phase.'
          : ' Doses 0, D, and E are mixed wells. Doses A, B, and C are the clean contrasts.'}
        {' '}{rows.length} rows.
      </p>
    </div>
  )
}
