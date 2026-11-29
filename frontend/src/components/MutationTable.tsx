import { useMemo, useState } from 'react'
import type { MutationLibrary } from '@/lib/api'
import { doseRateFor } from '@/lib/doseRates'
import { doseDeliveryNote, mutationDatasetId } from '@/lib/mutations'

type SortKey =
  | 'experiment'
  | 'sample'
  | 'dose'
  | 'predicted'
  | 'measured'
  | 'week'
  | 'replicate'
  | 'genotype'
  | 'n_snp'
  | 'n_indel'
  | 'n_large_indel'
  | 'n_bnd_final'
  | 'n_bnd_filtered'
  | 'median_vaf'
  | 'median_dp'

type SortDir = 'asc' | 'desc'

function doseCode(row: MutationLibrary): string {
  const rate = doseRateFor(mutationDatasetId(row.experiment), row.dose)
  return rate.campaignCode ? `${rate.code} (${rate.campaignCode})` : rate.code
}

function rateText(row: MutationLibrary, field: 'predicted' | 'measured'): string {
  const rate = doseRateFor(mutationDatasetId(row.experiment), row.dose)
  return field === 'predicted' ? rate.predictedMgyPerH : rate.measuredMgyPerH
}

function rateNumber(row: MutationLibrary, field: 'predicted' | 'measured'): number | null {
  const text = rateText(row, field)
  if (text === '—') return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

function formatVaf(value: number | null): string {
  if (value == null) return '—'
  return value.toFixed(3)
}

function formatDepth(value: number | null): string {
  if (value == null) return '—'
  return value.toFixed(1)
}

export default function MutationTable({ rows }: { rows: MutationLibrary[] }) {
  const [sortKey, setSortKey] = useState<SortKey>('experiment')
  const [sortDir, setSortDir] = useState<SortDir>('asc')

  const sortedRows = useMemo(() => {
    const arr = [...rows]
    arr.sort((a, b) => {
      let av: string | number | null
      let bv: string | number | null
      if (sortKey === 'predicted' || sortKey === 'measured') {
        av = rateNumber(a, sortKey)
        bv = rateNumber(b, sortKey)
      } else if (sortKey === 'dose') {
        av = doseCode(a)
        bv = doseCode(b)
      } else {
        av = a[sortKey] ?? null
        bv = b[sortKey] ?? null
      }
      if (av == null && bv == null) return 0
      if (av == null) return 1
      if (bv == null) return -1
      const cmp = typeof av === 'string' || typeof bv === 'string'
        ? String(av).localeCompare(String(bv))
        : av - bv
      if (cmp !== 0) return sortDir === 'asc' ? cmp : -cmp
      return a.experiment - b.experiment || a.week - b.week || a.sample.localeCompare(b.sample)
    })
    return arr
  }, [rows, sortKey, sortDir])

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
    const headers = [
      'experiment', 'sample', 'dose', 'campaign_code', 'predicted_mGy_h', 'measured_mGy_h',
      'poorly_delivered', 'week', 'replicate', 'genotype', 'nick_genotype', 'contaminated',
      'n_snp', 'n_indel', 'n_large_indel', 'n_bnd_final', 'n_bnd_filtered', 'median_vaf', 'median_dp',
    ]
    const csvRows = sortedRows.map((row) => {
      const rate = doseRateFor(mutationDatasetId(row.experiment), row.dose)
      return [
        row.experiment,
        row.sample,
        row.dose,
        rate.campaignCode ?? '',
        rate.predictedMgyPerH,
        rate.measuredMgyPerH,
        doseDeliveryNote(row.experiment, row.dose) ? 'yes' : '',
        row.week,
        row.replicate ?? '',
        row.genotype,
        row.nick_genotype,
        row.contaminated ? 'yes' : '',
        row.n_snp,
        row.n_indel,
        row.n_large_indel,
        row.n_bnd_final,
        row.n_bnd_filtered,
        row.median_vaf ?? '',
        row.median_dp ?? '',
      ].join(',')
    })
    const csv = [headers.join(','), ...csvRows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'rpe1_dna_mutation_counts.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const columns: [SortKey, string][] = [
    ['experiment', 'Experiment'],
    ['sample', 'Sample'],
    ['dose', 'Dose'],
    ['predicted', 'Predicted (mGy/h)'],
    ['measured', 'Measured (mGy/h)'],
    ['week', 'Week'],
    ['replicate', 'Replicate'],
    ['genotype', 'Genotype'],
    ['n_snp', 'SNP'],
    ['n_indel', 'Indel'],
    ['n_large_indel', 'Large indel'],
    ['n_bnd_final', 'SV kept'],
    ['n_bnd_filtered', 'SV filtered'],
    ['median_vaf', 'Median VAF'],
    ['median_dp', 'Median depth'],
  ]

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
            {sortedRows.map((row) => {
              const note = doseDeliveryNote(row.experiment, row.dose)
              return (
                <tr key={row.sample} className="border-b last:border-0 hover:bg-muted/30 transition-colors">
                  <td className="px-3 py-1.5 tabular-nums">{row.experiment}</td>
                  <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap">{row.sample}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    <span className="font-mono">{doseCode(row)}</span>
                    {note && <span className="block text-[11px] text-muted-foreground">{note}</span>}
                  </td>
                  <td className="px-3 py-1.5 tabular-nums">{rateText(row, 'predicted')}</td>
                  <td className="px-3 py-1.5 tabular-nums">{rateText(row, 'measured')}</td>
                  <td className="px-3 py-1.5 tabular-nums">{row.week}</td>
                  <td className="px-3 py-1.5">{row.replicate ?? '—'}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {row.genotype}
                    {row.contaminated && (
                      <span className="ml-1.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
                        contaminated
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 tabular-nums">{row.n_snp}</td>
                  <td className="px-3 py-1.5 tabular-nums">{row.n_indel}</td>
                  <td className="px-3 py-1.5 tabular-nums">{row.n_large_indel}</td>
                  <td className="px-3 py-1.5 tabular-nums">{row.n_bnd_final}</td>
                  <td className="px-3 py-1.5 tabular-nums">{row.n_bnd_filtered}</td>
                  <td className="px-3 py-1.5 tabular-nums">{formatVaf(row.median_vaf)}</td>
                  <td className="px-3 py-1.5 tabular-nums">{formatDepth(row.median_dp)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-muted-foreground">
        {rows.length} libraries. Genotype is the filename genotype. Contaminated libraries are knockout at the CDKN1A nick
        and were called against knockout d0. Large indels are already inside the indel count. Structural variants are not in the bars.
      </p>
    </div>
  )
}
