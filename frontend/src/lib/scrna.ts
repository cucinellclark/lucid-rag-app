/**
 * Week-9 single-cell doses with a KO-versus-WT contrast: 0, 0.003, 0.03, 0.3 Gy.
 * Samples use the corrected well map; the WT cultures at 3 and 6 Gy were knockout.
 */
export const SCRNA_DOSES = ['0', 'A', 'B', 'C'] as const

export const SCRNA_PHASES = [
  { id: 'G1', label: 'G1', color: '#2563eb' },
  { id: 'S', label: 'S', color: '#d97706' },
  { id: 'G2M', label: 'G2/M', color: '#059669' },
] as const

const DOSE_GY: Record<string, string> = { '0': '0 Gy', A: '0.003 Gy', B: '0.03 Gy', C: '0.3 Gy' }

export function scrnaDoseTick(dose: string): string {
  return DOSE_GY[dose] ?? dose
}

export function scrnaPhaseLabel(phase: string): string {
  return SCRNA_PHASES.find((item) => item.id === phase)?.label ?? phase
}

export function scrnaDoseRank(dose: string): number {
  const index = SCRNA_DOSES.indexOf(dose as (typeof SCRNA_DOSES)[number])
  return index === -1 ? 99 : index
}

export function scrnaPhaseRank(phase: string): number {
  const index = SCRNA_PHASES.findIndex((item) => item.id === phase)
  return index === -1 ? 99 : index
}

export const SCRNA_COLLECTIONS = [
  { id: 'hallmark', label: 'Hallmark' },
  { id: 'reactome', label: 'Reactome' },
  { id: 'go_bp', label: 'GO Biological Process' },
] as const

export type ScrnaCollectionId = (typeof SCRNA_COLLECTIONS)[number]['id']
export type ScrnaSource = 'contrast' | 'abc'
