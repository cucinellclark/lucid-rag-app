import { useState, useMemo } from 'react'
import type { PathwayRow } from '@/lib/api'
import { doseRateFor } from '@/lib/doseRates'

interface Props {
  rows: PathwayRow[]
  term: string
  datasetId: string
}

type SortKey = 'term' | 'week' | 'dose' | 'predicted' | 'measured' | 'nes' | 'fdr' | 'significant'
type SortDir = 'asc' | 'desc'

function rateSortValue(datasetId: string, row: PathwayRow, field: 'predicted' | 'measured'): number | null {
  if (!row.dose) return null
  const text = doseRateFor(datasetId, row.dose)[field === 'predicted' ? 'predictedMgyPerH' : 'measuredMgyPerH']
  if (text === '—') return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

function getSignificance(row: PathwayRow): string {
  if (row.fdr == null) return '-'
  if (row.fdr <= 0.05) return 'Yes'
  return 'No'
}

function sigBadgeClass(sig: string): string {
  if (sig === 'Yes') return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300'
  return 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
}

function formatNes(val: number | null): string {
  if (val == null) return '-'
  return val.toFixed(4)
}

function formatFdr(val: number | null): string {
  if (val == null) return '-'
  if (val === 0) return '0'
  if (val < 0.001) return val.toExponential(2)
  return val.toFixed(4)
}

export default function PathwayTable({ rows, term, datasetId }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>('week')
  const [sortDir, setSortDir] = useState<SortDir>('asc')

  const sortedRows = useMemo(() => {
    const arr = [...rows]
    arr.sort((a, b) => {
      let av: string | number | null
      let bv: string | number | null

      if (sortKey === 'term') {
        av = term
        bv = term
      } else if (sortKey === 'significant') {
        const order = { Yes: 0, No: 1, '-': 2 }
        av = order[getSignificance(a) as keyof typeof order] ?? 2
        bv = order[getSignificance(b) as keyof typeof order] ?? 2
      } else if (sortKey === 'predicted' || sortKey === 'measured') {
        av = rateSortValue(datasetId, a, sortKey)
        bv = rateSortValue(datasetId, b, sortKey)
      } else if (sortKey === 'nes') {
        av = a.nes
        bv = b.nes
      } else if (sortKey === 'fdr') {
        av = a.fdr
        bv = b.fdr
      } else {
        av = a[sortKey]
        bv = b[sortKey]
      }

      if (av == null && bv == null) return 0
      if (av == null) return 1
      if (bv == null) return -1

      const cmp = typeof av === 'string' ? av.localeCompare(String(bv)) : (av as number) - (bv as number)
      return sortDir === 'asc' ? cmp : -cmp
    })
    return arr
  }, [rows, datasetId, term, sortKey, sortDir])

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'))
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
    const headers = ['Term', 'Week', 'Dose', 'CampaignCode', 'Predicted_mGy_h', 'Measured_mGy_h', 'NES', 'FDR_qval', 'Significant']
    const csvRows = sortedRows.map((row) => {
      const rate = row.dose ? doseRateFor(datasetId, row.dose) : null
      return [
        term,
        row.week ?? '',
        row.dose ?? '',
        rate?.campaignCode ?? '',
        rate?.predictedMgyPerH ?? '',
        rate?.measuredMgyPerH ?? '',
        row.nes ?? '',
        row.fdr ?? '',
        getSignificance(row),
      ].join(',')
    })
    const csv = [headers.join(','), ...csvRows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${term.replace(/\//g, '_')}_pathway.csv`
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
                ['term', 'Term'],
                ['week', 'Week'],
                ['dose', 'Code'],
                ['predicted', 'Predicted (mGy/h)'],
                ['measured', 'Measured (mGy/h)'],
                ['nes', 'NES'],
                ['fdr', 'FDR q-val'],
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
                  <td className="px-3 py-1.5">{term}</td>
                  <td className="px-3 py-1.5 tabular-nums">{row.week ?? '-'}</td>
                  <td className="px-3 py-1.5 font-mono">{code}</td>
                  <td className="px-3 py-1.5 tabular-nums">{rate?.predictedMgyPerH ?? '-'}</td>
                  <td className="px-3 py-1.5 tabular-nums">{rate?.measuredMgyPerH ?? '-'}</td>
                  <td className="px-3 py-1.5 tabular-nums font-medium">{formatNes(row.nes)}</td>
                  <td className="px-3 py-1.5 tabular-nums">{formatFdr(row.fdr)}</td>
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
        Significant: FDR q-val &le; 0.05. {rows.length} rows total.
      </p>
    </div>
  )
}
