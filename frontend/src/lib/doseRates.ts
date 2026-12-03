/** Dose rates in mGy/h for Gene Explorer labels.

Values are the Predicted and Actual columns of
Study_RPE1_Recovery/actual_dose_rates.txt. The same pair is shown for every
study that uses that dose code. Experiment 3 numeric labels map onto dA–dE.
d0 is the unirradiated control and was not measured.

Predicted dF–dJ in that file are 0.01, 0.05, 0.5, 4.7, and 9.4. Some analysis
scripts instead use a nominal map of 0.003, 0.03, 0.3, 3, and 6.
*/

export interface DoseRateInfo {
  /** Dose code as stored on the row. Experiment 3 keeps the numeric label. */
  code: string
  /** Matching dA–dJ code when the stored label is numeric. */
  campaignCode: string | null
  predictedMgyPerH: string
  measuredMgyPerH: string
}

export interface RatePair {
  predicted: string
  measured: string
}

export const RATES: Record<string, RatePair> = {
  d0: { predicted: '0', measured: '—' },
  dA: { predicted: '0.001', measured: '0.36' },
  dB: { predicted: '0.01', measured: '0.20' },
  dC: { predicted: '0.1', measured: '0.40' },
  dD: { predicted: '1', measured: '1.47' },
  dE: { predicted: '2', measured: '2.62' },
  dF: { predicted: '0.01', measured: '0.53' },
  dG: { predicted: '0.05', measured: '0.43' },
  dH: { predicted: '0.5', measured: '0.90' },
  dI: { predicted: '4.7', measured: '3.92' },
  dJ: { predicted: '9.4', measured: '8.23' },
}

/** Experiment 3 sample labels, mapped onto the dA–dE series. */
export const EXP3_TO_CAMPAIGN: Record<string, string> = {
  '0.001': 'dA',
  '0.01': 'dB',
  '0.1': 'dC',
  '1': 'dD',
  '2': 'dE',
}

const DOSE_ORDER = [
  'd0', 'dA', 'dB', 'dC', 'dD', 'dE', 'dF', 'dG', 'dH', 'dI', 'dJ',
  '0.001', '0.01', '0.1', '1', '2',
]

export function compareDoses(a: string, b: string): number {
  const ia = DOSE_ORDER.indexOf(a)
  const ib = DOSE_ORDER.indexOf(b)
  if (ia === -1 && ib === -1) return a.localeCompare(b)
  if (ia === -1) return 1
  if (ib === -1) return -1
  return ia - ib
}

export function doseRateFor(datasetId: string, dose: string): DoseRateInfo {
  const campaignCode = datasetId === 'rpe1_exp3'
    ? EXP3_TO_CAMPAIGN[dose] ?? null
    : dose in RATES
      ? dose
      : null
  const rates = campaignCode ? RATES[campaignCode] : undefined
  return {
    code: dose,
    campaignCode: datasetId === 'rpe1_exp3' ? campaignCode : null,
    predictedMgyPerH: rates?.predicted ?? '—',
    measuredMgyPerH: rates?.measured ?? '—',
  }
}

export function doseColorKey(datasetId: string, dose: string): string {
  return doseRateFor(datasetId, dose).campaignCode ?? dose
}

/** Bar colors. dA–dE and dF–dJ share a palette because they are paired series. */
const DOSE_COLORS: Record<string, string> = {
  dA: '#4e79a7',
  dB: '#59a14f',
  dC: '#f28e2b',
  dD: '#e15759',
  dE: '#76b7b2',
  dF: '#4e79a7',
  dG: '#59a14f',
  dH: '#f28e2b',
  dI: '#e15759',
  dJ: '#76b7b2',
  d0: '#9ca3af',
}

const PALETTE = ['#4e79a7', '#59a14f', '#f28e2b', '#e15759', '#76b7b2', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac', '#edc948']

export function doseColor(datasetId: string, dose: string, index = 0): string {
  const key = doseColorKey(datasetId, dose)
  return DOSE_COLORS[key] ?? PALETTE[index % PALETTE.length]
}

/** Short label: code, predicted mGy/h, measured mGy/h. */
export function doseRateLabel(datasetId: string, dose: string): string {
  const rate = doseRateFor(datasetId, dose)
  const code = rate.campaignCode ? `${rate.code} (${rate.campaignCode})` : rate.code
  return `${code} · predicted ${rate.predictedMgyPerH} · measured ${rate.measuredMgyPerH} mGy/h`
}
