/** Compact RPE1 Experiment 1 page data.
 *
 * Values are transcribed from the 2026-12-15 read-only analysis audit at
 * ~/experiment_prompts/rpe1_exp1_analysis_report.md. The original NFS source
 * roots were not mounted on the web host when this page was built. These are
 * existing results, not a new analysis. Each section below names its source.
 */

export type DoseCode = 'dA' | 'dB' | 'dC' | 'dD' | 'dE'

export const DOSE_CODES: DoseCode[] = ['dA', 'dB', 'dC', 'dD', 'dE']

export interface DegWeek {
  week: number
  counts: Record<DoseCode, number>
  total: number
}

/** Campaign 1 rows with padj < 0.05 and |log2FC| >= 1.
 * Source: RPE1_Campaigns_1-3_Summary/tables/deg_counts_by_campaign_dose_week.tsv
 * Audit section 7.1; independently checked against the complete 45-contrast DE table.
 */
export const DEG_WEEKS: DegWeek[] = [
  { week: 1, counts: { dA: 60, dB: 14, dC: 13, dD: 39, dE: 92 }, total: 218 },
  { week: 2, counts: { dA: 334, dB: 174, dC: 147, dD: 220, dE: 343 }, total: 1218 },
  { week: 3, counts: { dA: 171, dB: 126, dC: 0, dD: 270, dE: 228 }, total: 795 },
  { week: 4, counts: { dA: 308, dB: 260, dC: 135, dD: 368, dE: 265 }, total: 1336 },
  { week: 5, counts: { dA: 91, dB: 83, dC: 40, dD: 33, dE: 55 }, total: 302 },
  { week: 6, counts: { dA: 42, dB: 20, dC: 44, dD: 39, dE: 39 }, total: 184 },
  { week: 7, counts: { dA: 56, dB: 42, dC: 32, dD: 93, dE: 106 }, total: 329 },
  { week: 8, counts: { dA: 117, dB: 44, dC: 36, dD: 102, dE: 287 }, total: 586 },
  { week: 9, counts: { dA: 159, dB: 90, dC: 130, dD: 99, dE: 329 }, total: 807 },
]

export const DEG_DOSE_TOTALS: Record<DoseCode, number> = {
  dA: 1338,
  dB: 853,
  dC: 577,
  dD: 1263,
  dE: 1744,
}

export interface ControlCheckWeek {
  week: number
  irradiatedVsControl: number
  controlVsControlMedian: number
  irradiatedVsIrradiatedMedian: number
}

/** Genes with |log2 CPM difference| > 1 in the descriptive control check.
 * Source: RPE1_Campaigns_1-3_Summary/tables/control_vs_irradiated_week_check.tsv
 * Audit section 7.2. Only W4/W5 were transcribed into the audit report.
 */
export const CONTROL_CHECK: ControlCheckWeek[] = [
  {
    week: 4,
    irradiatedVsControl: 65,
    controlVsControlMedian: 62,
    irradiatedVsIrradiatedMedian: 1,
  },
  {
    week: 5,
    irradiatedVsControl: 8,
    controlVsControlMedian: 13,
    irradiatedVsIrradiatedMedian: 1,
  },
]

export interface HallmarkSnapshot {
  pathway: string
  nes: number[]
  week4Fdr?: number
}

/** Selected Campaign 1 radiation NES values for W1, W2, W4, and W5.
 * Source: RPE1_Campaigns_1-3_Summary/tables/hallmark_gsea_all.tsv
 * Audit section 7.3. This is a selected snapshot, not the complete GSEA table.
 */
export const HALLMARK_WEEKS = [1, 2, 4, 5]
export const HALLMARK_SNAPSHOTS: HallmarkSnapshot[] = [
  { pathway: 'E2F Targets', nes: [-2.307, -3.185, 1.891, -2.038], week4Fdr: 0.00149 },
  { pathway: 'G2-M Checkpoint', nes: [-2.077, -2.951, 1.632, -1.602], week4Fdr: 0.00987 },
  { pathway: 'p53 Pathway', nes: [1.881, 2.153, 1.472, 1.686], week4Fdr: 0.0476 },
]

export interface RufusFinalCount {
  sample: string
  records: number
  provenance: string
}

/** Current RUFUS FINAL.vcf.gz non-header record counts.
 * Source: Study_9Week_RPE1_DNA/Rufus/*m7_L_all_control/*.FINAL.vcf.gz
 * Audit sections 6.7 and 7.6. These are mosaic-call records, not a normalized burden.
 */
export const RUFUS_FINAL_COUNTS: RufusFinalCount[] = [
  { sample: 'dE_W1_R1', records: 1, provenance: 'R1 final file; successful run log not verified' },
  { sample: 'dE_W1_R2', records: 0, provenance: 'January 2026 final call set' },
  { sample: 'dE_W4_R1', records: 5, provenance: 'January 2026 final call set' },
  { sample: 'dE_W9_R1', records: 84, provenance: 'R1 final file; successful run log not verified' },
  { sample: 'dE_W9_R2', records: 87, provenance: 'January 2026 final call set' },
]

export interface RufusSignature {
  sample: string
  totalSbs96: number
  leadingAssignments: string
  cosineSimilarity: string
}

/** The three Experiment 1 samples in the January 2026 RUFUS signature compilation.
 * Source: RPE1_All_Sigprofiler/top5_signatures_per_sample.csv and
 * sigProfilerAssignments/Assignment_Solution/Solution_Stats/Assignment_Solution_Samples_Stats.txt
 * Audit sections 6.6 and 7.6. The October R1-only calls are not included.
 */
export const RUFUS_SIGNATURES: RufusSignature[] = [
  { sample: 'dE_W1_R2', totalSbs96: 0, leadingAssignments: 'All zero', cosineSimilarity: '—' },
  {
    sample: 'dE_W4_R1',
    totalSbs96: 9,
    leadingAssignments: 'SBS9 5; SBS5 2; SBS10a 2',
    cosineSimilarity: '0.674',
  },
  {
    sample: 'dE_W9_R2',
    totalSbs96: 116,
    leadingAssignments: 'SBS18 56; SBS5 38; SBS20 14; SBS2 8',
    cosineSimilarity: '0.868',
  },
]

export interface CnvExample {
  sample: string
  segments: number
  cn0: number
  cn1: number
  cn2: number
  cn3: number
}

/** Selected segment-record counts, not independent CNV events or validated burden.
 * Source: RPE1_All_CopyNumbers/step4_cnv_RPE1_DNA_<sample>/*.call.cns
 * Audit sections 6.8 and 7.7.
 */
export const CNV_EXAMPLES: CnvExample[] = [
  { sample: 'dE_W1_R1', segments: 122, cn0: 0, cn1: 5, cn2: 117, cn3: 0 },
  { sample: 'dE_W4_R1', segments: 59, cn0: 1, cn1: 9, cn2: 49, cn3: 0 },
  { sample: 'dE_W9_R2', segments: 106, cn0: 0, cn1: 6, cn2: 93, cn3: 7 },
]