/** Experiment posts listed on /experiments.

Each entry pairs metadata shown in the post header with a Markdown body in
./posts/<slug>.md. A post without a Markdown file renders the header only.
An experiment can also have extra pages, shown as tabs after its Overview,
each at /experiments/<slug>/<page> with its body in ./posts/<slug>/<page>.md.
Status drives the hub badge: `stub` has no write-up yet, `draft` is being
written, `published` is ready for readers.

Data only, with no Vite APIs, so scripts/build_experiments.mjs can bundle it
into public/experiments.json for the chat tools. Post loading is in
./registry.ts, which re-exports everything here.
*/

export type ExperimentGroup = 'rpe1' | 'joined' | 'cellpainting' | 'other'
export type ExperimentStatus = 'stub' | 'draft' | 'published'

export interface ToolLink {
  label: string
  to: string
}

export interface Experiment {
  slug: string
  title: string
  group: ExperimentGroup
  status: ExperimentStatus
  /** One line for the hub card. */
  summary: string
  cellLine: string
  design: string
  /** Dose codes as stored in the expression database, for the dose-rate slot. */
  doses: string[]
  timepoints: string
  assays: string[]
  /** Expression dataset ids this post draws on. The first one keys dose labels. */
  datasetIds: string[]
  /** Analysis folders on the NFS share or in the home directory. */
  sources: string[]
  tools: ToolLink[]
  /** Image folder under frontend/public/cellpainting/, for the Cell Painting slots. */
  cellPaintingSet?: string
  /** Extra pages shown as tabs after the Overview. */
  pages?: ExperimentPage[]
  /** Hypothesis ids (from public/hypotheses.json) this post is evidence for.
      Curated by hand; the site never infers these. Checked by
      scripts/build_hypotheses.py. */
  hypotheses?: string[]
}

export interface ExperimentPage {
  slug: string
  /** Tab label. */
  title: string
  status: ExperimentStatus
}

export const GROUP_LABELS: Record<ExperimentGroup, string> = {
  rpe1: 'RPE1 experiments',
  joined: 'Joined analyses',
  cellpainting: 'Cell Painting',
  other: 'HUVEC and Fibroblast',
}

export const GROUP_ORDER: ExperimentGroup[] = ['rpe1', 'joined', 'cellpainting', 'other']

const NFS = '/nfs/ml_lab/projects/ml_lab/LUCID'

const GENE_EXPLORER: ToolLink = { label: 'Gene Explorer', to: '/expression' }
const MUTATIONS: ToolLink = { label: 'DNA Mutations', to: '/mutations' }

export const EXPERIMENTS: Experiment[] = [
  {
    slug: 'rpe1-exp1',
    title: 'RPE1 Experiment 1',
    group: 'rpe1',
    status: 'draft',
    summary: 'Nine weeks of dA–dE RNA-seq with weekly controls; sparse dE/d0 DNA-seq at weeks 1, 4, and 9.',
    cellLine: 'RPE1',
    design: 'RNA: irradiated vs same-week d0, 2 vs 2 with pydeseq2; DNA: dE/d0 only',
    doses: ['dA', 'dB', 'dC', 'dD', 'dE'],
    timepoints: 'RNA: Weeks 1–9 plus Day 0; DNA: Weeks 1, 4, and 9',
    assays: ['Bulk RNA-seq', 'DNA-seq'],
    datasetIds: ['rpe1_exp1'],
    sources: [
      `${NFS}/Study_9Week_REP1_RNA`,
      `${NFS}/Study_9Week_RPE1_DNA`,
      `${NFS}/RPE1_Campaigns_1-3_Summary`,
      `${NFS}/RPE1_All_Sigprofiler`,
      `${NFS}/RPE1_All_CopyNumbers`,
      `${NFS}/Study_RPE1_Recovery/actual_dose_rates.txt`,
    ],
    tools: [GENE_EXPLORER, MUTATIONS],
  },
  {
    slug: 'rpe1-exp2',
    title: 'RPE1 Experiment 2',
    group: 'rpe1',
    status: 'stub',
    summary: 'Nine weeks of chronic irradiation at doses dF–dJ.',
    cellLine: 'RPE1',
    design: 'During irradiation, DESeq2 vs weekly controls',
    doses: ['dF', 'dG', 'dH', 'dI', 'dJ'],
    timepoints: 'Weeks 1–9',
    assays: ['Bulk RNA-seq', 'DNA-seq'],
    datasetIds: ['rpe1_exp2'],
    sources: [`${NFS}/Study_9Week_RPE1_RNA_Experiment2`, `${NFS}/Study_9Week_RPE1_DNA_Experiment2`],
    tools: [GENE_EXPLORER, MUTATIONS],
  },
  {
    slug: 'rpe1-exp3',
    title: 'RPE1 Experiment 3 (ORNL)',
    group: 'rpe1',
    status: 'stub',
    summary: 'ORNL run at numeric doses 0.001–2, one replicate, pooled controls.',
    cellLine: 'RPE1',
    design: 'During irradiation, edgeR vs pooled controls',
    doses: ['0.001', '0.01', '0.1', '1', '2'],
    timepoints: 'Weeks 1–10 (no week 6)',
    assays: ['Bulk RNA-seq', 'DNA-seq'],
    datasetIds: ['rpe1_exp3'],
    sources: [`${NFS}/ORNL_RPE1_Exp1_RNA`, `${NFS}/ORNL_RPE1_Exp1_DNA`],
    tools: [GENE_EXPLORER, MUTATIONS],
  },
  {
    slug: 'rpe1-recovery',
    title: 'RPE1 Recovery',
    group: 'rpe1',
    status: 'stub',
    summary: 'What remains after irradiation stops: eight sessions across two campaigns.',
    cellLine: 'RPE1',
    design: 'Post-irradiation recovery, DESeq2 vs control',
    doses: ['dA', 'dB', 'dC', 'dD', 'dE', 'dF', 'dG', 'dH', 'dI', 'dJ'],
    timepoints: 'Sessions S1–S8',
    assays: ['Bulk RNA-seq'],
    datasetIds: ['rpe1_recovery1'],
    sources: [`${NFS}/Study_RPE1_Recovery`],
    tools: [GENE_EXPLORER],
  },
  {
    slug: 'rpe1-exp4-cdkn1a',
    title: 'RPE1 Experiment 4: CDKN1A knockout',
    group: 'rpe1',
    status: 'stub',
    summary: 'CDKN1A knockout and wild type side by side, with bulk RNA, DNA, and week-9 single-cell RNA.',
    cellLine: 'RPE1 (CDKN1A KO and WT)',
    design: 'During irradiation; each genotype vs its d0 control, and KO vs WT',
    doses: ['d0', 'dF', 'dG', 'dH', 'dI', 'dJ'],
    timepoints: 'Weeks 0–9',
    assays: ['Bulk RNA-seq', 'DNA-seq', 'scRNA-seq (Parse, week 9)'],
    datasetIds: ['rpe1_exp4_ko', 'rpe1_exp4_wt', 'rpe1_ko_vs_wt'],
    sources: [
      `${NFS}/Study_RPE1_CDKN1A_Knockout1_RNA`,
      `${NFS}/Study_RPE1_CDKN1A_Knockout1_DNA`,
      `${NFS}/Study_RPE1_CDKN1A_Knockout1_SingleCellRNASeq`,
      '/home/ac.cucinell/LUCID/SingleCellRNASeqAnalysis_RPE12026',
    ],
    tools: [GENE_EXPLORER, { label: 'Single Cell', to: '/single-cell' }, MUTATIONS],
    pages: [{ slug: 'cell-states', title: 'Cell states (week 9 single cell)', status: 'draft' }],
  },
  {
    slug: 'recovery-vs-irradiation',
    title: 'Recovery vs during irradiation',
    group: 'joined',
    status: 'stub',
    summary: 'Do the genes that persist in Recovery behave the same way in Experiments 1 and 2?',
    cellLine: 'RPE1',
    design: 'Recovery persistent genes compared against Experiments 1 and 2',
    doses: ['dA', 'dB', 'dC', 'dD', 'dE', 'dF', 'dG', 'dH', 'dI', 'dJ'],
    timepoints: 'Weeks 1–9 and sessions S1–S8',
    assays: ['Bulk RNA-seq'],
    datasetIds: ['rpe1_recovery1', 'rpe1_exp1', 'rpe1_exp2'],
    sources: [`${NFS}/Study_RPE1_Recovery/CompareRadExperiments`],
    tools: [GENE_EXPLORER],
  },
  {
    slug: 'cross-experiment-dose-response',
    title: 'Dose response across experiments',
    group: 'joined',
    status: 'stub',
    summary: 'Per-gene dose slopes in Experiments 1–3, and the genes they share.',
    cellLine: 'RPE1',
    design: 'Harmonised DE across Experiments 1–3, per-gene dose-response metrics',
    doses: ['dA', 'dB', 'dC', 'dD', 'dE', 'dF', 'dG', 'dH', 'dI', 'dJ'],
    timepoints: 'Weeks 1–10',
    assays: ['Bulk RNA-seq'],
    datasetIds: ['rpe1_exp1', 'rpe1_exp2', 'rpe1_exp3'],
    sources: [`${NFS}/RPE1_All_RNASeq/radiation_dose_response/output/run_20260209_110842`],
    tools: [GENE_EXPLORER],
  },
  {
    slug: 'claim-ddr-breakpoint',
    title: 'Claim 2.4: DDR breakpoint',
    group: 'joined',
    status: 'stub',
    summary: 'Is there a DNA-damage-response breakpoint near 0.05–0.1 mGy/h?',
    cellLine: 'RPE1',
    design: 'Breakpoint and model comparison on DDR genes, nominal vs measured dose rate',
    doses: ['dA', 'dB', 'dC', 'dD', 'dE', 'dF', 'dG', 'dH', 'dI', 'dJ'],
    timepoints: 'Weeks 1–9',
    assays: ['Bulk RNA-seq'],
    datasetIds: ['rpe1_exp1', 'rpe1_exp2'],
    sources: ['/home/ac.cucinell/LUCID/Claims/2.4_DDR_Breakpoint'],
    tools: [GENE_EXPLORER],
  },
  {
    slug: 'claim-piecewise-vs-lnt',
    title: 'Claim 2.6: piecewise vs LNT',
    group: 'joined',
    status: 'stub',
    summary: 'Does a piecewise dose-response fit better than linear no-threshold?',
    cellLine: 'RPE1',
    design: 'Model selection on genes, pathways, and PCA scores',
    doses: ['dA', 'dB', 'dC', 'dD', 'dE', 'dF', 'dG', 'dH', 'dI', 'dJ'],
    timepoints: 'Weeks 1–9',
    assays: ['Bulk RNA-seq'],
    datasetIds: ['rpe1_exp1', 'rpe1_exp2'],
    sources: [
      '/home/ac.cucinell/LUCID/Claims/2.6_Piecewise_vs_LNT',
      '/home/ac.cucinell/LUCID/Claims/2.6_Piecewise_vs_LNT_v2',
    ],
    tools: [GENE_EXPLORER],
  },
  {
    slug: 'cellpainting-dose-plates-2026-09',
    title: 'Cell Painting: H2AX and 53BP1 dose plates',
    group: 'cellpainting',
    status: 'draft',
    summary: 'Etoposide dose series on three RPE-1 plates: H2AX, 53BP1, and both, at three antibody dilutions.',
    cellLine: 'RPE-1',
    design: 'Etoposide 0–100 µM plus 0.1% and 1.5% DMSO; plate 1 H2AX, plate 2 53BP1, plate 3 both',
    doses: ['0', '0.1', '1', '10', '50', '100 µM'],
    timepoints: 'One timepoint (imaged 2026-09-12)',
    assays: ['Cell Painting (Opera Phenix, 20×)', 'H2AX and 53BP1 immunofluorescence'],
    datasetIds: [],
    sources: [`${NFS}/CellPainting/analysis/results_doseplates_v1`, `${NFS}/CellPainting/ANALYSIS_PIPELINE_PLAN.md`],
    tools: [{ label: '53BP1 Classification', to: '/cellpainting/53bp1' }],
    cellPaintingSet: '2026-09-dose-plates',
  },
  {
    slug: 'huvec-exp1',
    title: 'HUVEC Experiment 1',
    group: 'other',
    status: 'stub',
    summary: 'Three weeks of chronic irradiation in HUVEC at doses dA–dE.',
    cellLine: 'HUVEC',
    design: 'During irradiation, DESeq2 vs control',
    doses: ['dA', 'dB', 'dC', 'dD', 'dE'],
    timepoints: 'Weeks 1–3',
    assays: ['Bulk RNA-seq', 'DNA-seq'],
    datasetIds: ['huvec_exp1'],
    sources: [`${NFS}/Study_3Week_HUVEC_RNA`, `${NFS}/Study_3Week_HUVEC_DNA`],
    tools: [GENE_EXPLORER],
  },
  {
    slug: 'fibroblast-exp1',
    title: 'Fibroblast Experiment 1',
    group: 'other',
    status: 'stub',
    summary: 'Fibroblasts at doses dA–dE, sparse weeks 1–5.',
    cellLine: 'Fibroblast',
    design: 'During irradiation, DESeq2 vs control',
    doses: ['dA', 'dB', 'dC', 'dD', 'dE'],
    timepoints: 'Weeks 1–5 (sparse)',
    assays: ['Bulk RNA-seq'],
    datasetIds: ['fibroblast_exp1'],
    sources: [`${NFS}/Study_3Week_Fibro_RNA`],
    tools: [GENE_EXPLORER],
  },
  {
    slug: 'fibroblast-exp2',
    title: 'Fibroblast Experiment 2',
    group: 'other',
    status: 'stub',
    summary: 'Second fibroblast run at doses dA–dE, weeks 1–4.',
    cellLine: 'Fibroblast',
    design: 'During irradiation, DESeq2 vs control',
    doses: ['dA', 'dB', 'dC', 'dD', 'dE'],
    timepoints: 'Weeks 1–4',
    assays: ['Bulk RNA-seq'],
    datasetIds: ['fibroblast_exp2'],
    sources: [`${NFS}/Study2_Fibro_RNA`],
    tools: [GENE_EXPLORER],
  },
]
