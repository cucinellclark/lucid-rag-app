import type { MissingLibrary, MutationLibrary } from '@/lib/api'
import { compareDoses, doseRateFor, doseRateLabel } from '@/lib/doseRates'

export const SNP_COLOR = '#0072B2'
export const INDEL_COLOR = '#E69F00'

/** Low codes the dose-rate table marks as poorly delivered. */
const POORLY_DELIVERED = new Set(['dA', 'dB', 'dC', 'dF', 'dG', 'dH'])

export function mutationDatasetId(experiment: number): string {
  return experiment === 3 ? 'rpe1_exp3' : `rpe1_exp${experiment}`
}

export function doseDeliveryNote(experiment: number, dose: string): string | null {
  const rate = doseRateFor(mutationDatasetId(experiment), dose)
  const code = rate.campaignCode ?? dose
  return POORLY_DELIVERED.has(code) ? 'poorly delivered' : null
}

export function mutationDoseLabel(experiment: number, dose: string): string {
  const label = doseRateLabel(mutationDatasetId(experiment), dose)
  const note = doseDeliveryNote(experiment, dose)
  return note ? `${label} · ${note}` : label
}

export interface ChartSlot {
  key: string
  kind: 'bar' | 'gap' | 'missing'
  library: MutationLibrary | null
  missing: MissingLibrary | null
  tick: string
}

export interface ChartGroup {
  key: string
  label: string
  slots: ChartSlot[]
}

export interface ChartPanel {
  experiment: number
  title: string
  groups: ChartGroup[]
  slots: ChartSlot[]
  showWeekLabels: boolean
  xAxisLabel: string | null
}

function libraryKey(row: MutationLibrary): string {
  return `${row.experiment}:${row.sample}`
}

function gap(key: string): ChartSlot {
  return { key, kind: 'gap', library: null, missing: null, tick: '' }
}

function barSlot(row: MutationLibrary, tick: string): ChartSlot {
  return { key: libraryKey(row), kind: 'bar', library: row, missing: null, tick }
}

function byWeek<T extends { week: number }>(rows: T[]): Map<number, T[]> {
  const weeks = new Map<number, T[]>()
  rows.forEach((row) => {
    const group = weeks.get(row.week) ?? []
    group.push(row)
    weeks.set(row.week, group)
  })
  return weeks
}

function panel(experiment: number, title: string, groups: ChartGroup[], xAxisLabel: string | null, showWeekLabels: boolean): ChartPanel {
  return {
    experiment,
    title,
    groups,
    slots: groups.flatMap((group) => group.slots),
    showWeekLabels,
    xAxisLabel,
  }
}

function experiment1(rows: MutationLibrary[]): ChartPanel {
  const ordered = [...rows].sort((a, b) => a.week - b.week || (a.replicate ?? '').localeCompare(b.replicate ?? ''))
  const groups: ChartGroup[] = []
  ordered.forEach((row, index) => {
    if (index > 0 && row.week !== ordered[index - 1].week) {
      groups.push({ key: `gap-${row.week}`, label: '', slots: [gap(`e1-gap-${row.week}`)] })
    }
    const tick = `W${row.week}\n${row.replicate ?? ''}`.trim()
    groups.push({
      key: libraryKey(row),
      label: '',
      slots: [barSlot(row, tick)],
    })
  })
  return panel(1, 'Experiment 1, dE', groups, null, false)
}

function experiment2(rows: MutationLibrary[]): ChartPanel {
  const ordered = [...rows].sort((a, b) => a.week - b.week)
  const groups: ChartGroup[] = ordered.map((row) => ({
    key: libraryKey(row),
    label: '',
    slots: [barSlot(row, String(row.week))],
  }))
  return panel(2, 'Experiment 2, dJ', groups, 'Week', false)
}

function experiment3(rows: MutationLibrary[], missing: MissingLibrary[]): ChartPanel {
  const weeks = Array.from(new Set([...rows.map((row) => row.week), ...missing.map((row) => row.week)])).sort((a, b) => a - b)
  const doses = Array.from(new Set([...rows.map((row) => row.dose), ...missing.map((row) => row.dose)])).sort(compareDoses)
  const byKey = new Map(rows.map((row) => [`${row.dose}:${row.week}`, row]))
  const missingByKey = new Map(missing.map((row) => [`${row.dose}:${row.week}`, row]))
  const groups: ChartGroup[] = []
  weeks.forEach((week, weekIndex) => {
    const slots: ChartSlot[] = []
    doses.forEach((dose) => {
      const row = byKey.get(`${dose}:${week}`)
      const absent = missingByKey.get(`${dose}:${week}`)
      if (row) {
        slots.push(barSlot(row, dose))
      } else if (absent) {
        slots.push({
          key: `missing-${dose}-${week}`,
          kind: 'missing',
          library: null,
          missing: absent,
          tick: dose,
        })
      } else {
        slots.push(gap(`e3-empty-${dose}-${week}`))
      }
    })
    groups.push({ key: `week-${week}`, label: `Week ${week}`, slots })
    if (weekIndex < weeks.length - 1) {
      groups.push({ key: `gap-${week}`, label: '', slots: [gap(`e3-gap-${week}`)] })
    }
  })
  return panel(3, 'Experiment 3', groups, null, true)
}

function experiment4(rows: MutationLibrary[]): ChartPanel {
  const weeks = Array.from(byWeek(rows).keys()).sort((a, b) => a - b)
  const groups: ChartGroup[] = []
  weeks.forEach((week, weekIndex) => {
    const weekRows = rows.filter((row) => row.week === week)
    const doses: string[] = []
    weekRows.forEach((row) => {
      if (!doses.includes(row.dose)) doses.push(row.dose)
    })
    doses.sort(compareDoses)
    const slots: ChartSlot[] = []
    doses.forEach((dose, doseIndex) => {
      const pair = weekRows
        .filter((row) => row.dose === dose)
        .sort((a, b) => Number(a.genotype === 'WT') - Number(b.genotype === 'WT'))
      pair.forEach((row) => {
        slots.push(barSlot(row, `${row.genotype}\n${row.dose}`))
      })
      if (doseIndex < doses.length - 1) slots.push(gap(`e4-dose-${week}-${dose}`))
    })
    groups.push({ key: `week-${week}`, label: `Week ${week}`, slots })
    if (weekIndex < weeks.length - 1) {
      groups.push({ key: `gap-${week}`, label: '', slots: [gap(`e4-gap-${week}`)] })
    }
  })
  return panel(4, 'Experiment 4, genotype-matched', groups, null, true)
}

export function mutationPanels(libraries: MutationLibrary[], missing: MissingLibrary[]): ChartPanel[] {
  const of = (experiment: number) => libraries.filter((row) => row.experiment === experiment)
  return [
    experiment1(of(1)),
    experiment2(of(2)),
    experiment3(of(3), missing.filter((row) => row.experiment === 3)),
    experiment4(of(4)),
  ]
}

export function sharedMutationMax(libraries: MutationLibrary[]): number {
  const peak = libraries.reduce((max, row) => Math.max(max, row.n_snp + row.n_indel), 0)
  return peak * 1.08
}

export function dosesInExperiment(libraries: MutationLibrary[], experiment: number): string[] {
  const doses: string[] = []
  libraries.filter((row) => row.experiment === experiment).forEach((row) => {
    if (!doses.includes(row.dose)) doses.push(row.dose)
  })
  if (experiment === 3 && !doses.includes('1')) doses.push('1')
  return doses.sort(compareDoses)
}
