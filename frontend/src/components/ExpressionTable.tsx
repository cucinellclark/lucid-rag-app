import { useState, useMemo } from 'react'
import type { ExpressionRow } from '@/lib/api'
import { doseRateFor } from '@/lib/doseRates'

interface Props {
  rows: ExpressionRow[]
  gene: string
  datasetId: string
}

type SortKey = keyof ExpressionRow | 'significant' | 'predicted' | 'measured'

function rateSortValue(datasetId: string, row: ExpressionRow, field: 'predicted' | 'measured'): number | null {
  if (!row.dose) return null
  const text = doseRateFor(datasetId, row.dose)[field === 'predicted' ? 'predictedMgyPerH' : 'measuredMgyPerH']
  if (text === '—') return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}
type SortDir = 'asc' | 'desc'

function getSignificance(row: ExpressionRow): string {
  if (row.padj == null) return '-'
  if (row.padj > 0.05) return 'No'
  if (row.log2FoldChange != null && Math.abs(row.log2FoldChange) >= 1) return 'Yes'
  return 'Nominal'
}

function sigBadgeClass(sig: string): string {
  switch (sig) {
    case 'Yes':
      return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300'
    case 'Nominal':
      return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300'
    default:
      return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
  }
}

function formatNumber(val: number | null, decimals: number = 4): string {
  if (val == null) return '-'
  if (Math.abs(val) < 0.001 && val !== 0) return val.toExponential(2)
  return val.toFixed(decimals)
}

function formatPvalue(val: number | null): string {
  if (val == null) return '-'
  if (val < 1e-100) return '< 1e-100'
  if (val < 0.001) return val.toExponential(2)
  return val.toFixed(4)
}

export default function ExpressionTable({ rows, gene, datasetId }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>('week')
  const [sortDir, setSortDir] = useState<SortDir>('asc')

  const sortedRows = useMemo(() => {
    const arr = [...rows]
    arr.sort((a, b) => {
      let av: string | number | null
      let bv: string | number | null

      if (sortKey === 'significant') {
        const order = { Yes: 0, Nominal: 1, No: 2, '-': 3 }
        av = order[getSignificance(a) as keyof typeof order] ?? 3
        bv = order[getSignificance(b) as keyof typeof order] ?? 3
      } else if (sortKey === 'predicted' || sortKey === 'measured') {
        av = rateSortValue(datasetId, a, sortKey)
        bv = rateSortValue(datasetId, b, sortKey)
      } else {
        av = a[sortKey] ?? null
        bv = b[sortKey] ?? null
      }

      if (av == null && bv == null) return 0
      if (av == null) return 1
      if (bv == null) return -1

      const cmp = typeof av === 'string' ? av.localeCompare(String(bv)) : (av as number) - (bv as number)
      return sortDir === 'asc' ? cmp : -cmp
    })
    return arr
  }, [rows, datasetId, sortKey, sortDir])

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir('asc')
    }
  }

  const sortIcon = (key: SortKey) => {
    if (sortKey !== key) return ' \u2195'
    return sortDir === 'asc' ? ' \u2191' : ' \u2193'
  }

  const downloadCsv = () => {
    const headers = ['Gene', 'Week', 'Dose', 'CampaignCode', 'Predicted_mGy_h', 'Measured_mGy_h', 'Condition', 'baseMean', 'log2FoldChange', 'lfcSE', 'stat', 'pvalue', 'padj', 'Significant']
    const csvRows = sortedRows.map((r) => {
      const rate = r.dose ? doseRateFor(datasetId, r.dose) : null
      return [
      r.gene,
      r.week ?? '',
      r.dose ?? '',
      rate?.campaignCode ?? '',
      rate?.predictedMgyPerH ?? '',
      rate?.measuredMgyPerH ?? '',
      r.condition ?? '',
      r.baseMean ?? '',
      r.log2FoldChange ?? '',
      r.lfcSE ?? '',
      r.stat ?? '',
      r.pvalue ?? '',
      r.padj ?? '',
      getSignificance(r),
    ].join(',')
    })
    const csv = [headers.join(','), ...csvRows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${gene}_expression.csv`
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
                ['week', 'Week'],
                ['dose', 'Code'],
                ['predicted', 'Predicted (mGy/h)'],
                ['measured', 'Measured (mGy/h)'],
                ['condition', 'Condition'],
                ['baseMean', 'baseMean'],
                ['log2FoldChange', 'log2FC'],
                ['lfcSE', 'lfcSE'],
                ['stat', 'stat'],
                ['pvalue', 'pvalue'],
                ['padj', 'padj'],
                ['significant', 'Sig?'],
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
            {sortedRows.map((row, i) => {
              const sig = getSignificance(row)
              const rate = row.dose ? doseRateFor(datasetId, row.dose) : null
              const code = rate ? (rate.campaignCode ? `${rate.code} (${rate.campaignCode})` : rate.code) : '-'
              return (
                <tr
                  key={i}
                  className="border-b last:border-0 hover:bg-muted/30 transition-colors"
                >
                  <td className="px-3 py-1.5 tabular-nums">{row.week ?? '-'}</td>
                  <td className="px-3 py-1.5 font-mono">{code}</td>
                  <td className="px-3 py-1.5 tabular-nums">{rate?.predictedMgyPerH ?? '-'}</td>
                  <td className="px-3 py-1.5 tabular-nums">{rate?.measuredMgyPerH ?? '-'}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{row.condition ?? '-'}</td>
                  <td className="px-3 py-1.5 tabular-nums">{formatNumber(row.baseMean, 2)}</td>
                  <td className="px-3 py-1.5 tabular-nums font-medium">{formatNumber(row.log2FoldChange)}</td>
                  <td className="px-3 py-1.5 tabular-nums">{formatNumber(row.lfcSE)}</td>
                  <td className="px-3 py-1.5 tabular-nums">{formatNumber(row.stat)}</td>
                  <td className="px-3 py-1.5 tabular-nums">{formatPvalue(row.pvalue)}</td>
                  <td className="px-3 py-1.5 tabular-nums">{formatPvalue(row.padj)}</td>
                  <td className="px-3 py-1.5">
                    <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-medium ${sigBadgeClass(sig)}`}>
                      {sig}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-muted-foreground">
        Significant: padj &le; 0.05 AND |log2FC| &ge; 1. Nominal: padj &le; 0.05 only.
        {' '}{rows.length} rows total.
      </p>
    </div>
  )
}
