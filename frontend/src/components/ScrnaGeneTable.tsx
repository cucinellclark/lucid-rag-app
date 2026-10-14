import { useMemo, useState } from 'react'
import type { ScrnaAbsentContrast, ScrnaGeneRow } from '@/lib/api'
import { scrnaDoseRank, scrnaPhaseLabel, scrnaPhaseRank } from '@/lib/scrna'

interface Props {
  gene: string
  rows: ScrnaGeneRow[]
  absent: ScrnaAbsentContrast[]
}

type SortKey = 'phase' | 'dose' | 'avg_log2fc' | 'pct_ko' | 'pct_wt' | 'p_val_adj'
type SortDir = 'asc' | 'desc'

function formatFold(value: number | null): string {
  if (value == null) return '-'
  return value.toFixed(4)
}

function formatFraction(value: number | null): string {
  if (value == null) return '-'
  return value.toFixed(3)
}

function formatP(value: number | null): string {
  if (value == null) return '-'
  if (value < 1e-100) return '< 1e-100'
  if (value < 0.001) return value.toExponential(2)
  return value.toFixed(4)
}

function compareRows(a: ScrnaGeneRow, b: ScrnaGeneRow, sortKey: SortKey, sortDir: SortDir): number {
  const value = (row: ScrnaGeneRow): number | null => {
    if (sortKey === 'phase') return scrnaPhaseRank(row.phase)
    if (sortKey === 'dose') return scrnaDoseRank(row.dose)
    if (sortKey === 'avg_log2fc') return row.avg_log2fc == null ? null : Math.abs(row.avg_log2fc)
    return row[sortKey]
  }
  const av = value(a)
  const bv = value(b)
  if (av == null && bv == null) return 0
  if (av == null) return 1
  if (bv == null) return -1
  const directed = sortDir === 'asc' ? av - bv : bv - av
  if (directed !== 0) return directed
  const dose = scrnaDoseRank(a.dose) - scrnaDoseRank(b.dose)
  if (dose !== 0) return dose
  return scrnaPhaseRank(a.phase) - scrnaPhaseRank(b.phase)
}

export default function ScrnaGeneTable({ gene, rows, absent }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>('avg_log2fc')
  const [sortDir, setSortDir] = useState<SortDir>('desc')

  const sortedRows = useMemo(
    () => [...rows].sort((a, b) => compareRows(a, b, sortKey, sortDir)),
    [rows, sortKey, sortDir],
  )

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir(key === 'avg_log2fc' ? 'desc' : 'asc')
    }
  }

  const sortIcon = (key: SortKey) => {
    if (sortKey !== key) return ' \u2195'
    return sortDir === 'asc' ? ' \u2191' : ' \u2193'
  }

  const downloadCsv = () => {
    const headers = ['phase', 'dose', 'avg_log2FC', 'pct_KO', 'pct_WT', 'p_val_adj']
    const csvRows = sortedRows.map((row) => [
      row.phase,
      row.dose,
      row.avg_log2fc ?? '',
      row.pct_ko ?? '',
      row.pct_wt ?? '',
      row.p_val_adj ?? '',
    ].join(','))
    const csv = [headers.join(','), ...csvRows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${gene}_scrna.csv`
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
              {([
                ['phase', 'Phase'],
                ['dose', 'Dose'],
                ['avg_log2fc', 'avg_log2FC'],
                ['pct_ko', 'pct KO'],
                ['pct_wt', 'pct WT'],
                ['p_val_adj', 'Adjusted p'],
              ] as [SortKey, string][]).map(([key, label]) => (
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
                <td className="px-3 py-1.5 font-mono">{row.dose}</td>
                <td className="px-3 py-1.5 tabular-nums font-medium">{formatFold(row.avg_log2fc)}</td>
                <td className="px-3 py-1.5 tabular-nums">{formatFraction(row.pct_ko)}</td>
                <td className="px-3 py-1.5 tabular-nums">{formatFraction(row.pct_wt)}</td>
                <td className="px-3 py-1.5 tabular-nums">{formatP(row.p_val_adj)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-muted-foreground">
        Ranked by |avg log2 fold change|. Positive avg_log2FC is higher in KO.
        pct KO and pct WT are the fraction of cells with a detected count in that well
        (FindMarkers pct.1 and pct.2). Adjusted p is a cell-level Wilcoxon rank-sum test
        that treats cells as replicates. Each contrast is one KO well versus one WT well,
        so this p-value is not a significance star. {rows.length} rows.
        {absent.length > 0 && (
          <>
            {' '}Not reported for {absent.map((item) => `${item.dose} ${scrnaPhaseLabel(item.phase)}`).join(', ')}.
            FindMarkers omits a gene when |avg log2 fold change| &lt; 0.1, or when it is
            detected in fewer than 5% of cells in both wells.
          </>
        )}
      </p>
    </div>
  )
}
