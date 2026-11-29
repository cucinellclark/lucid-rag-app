import { useState } from 'react'
import { Link } from 'react-router-dom'

const UMAPS = [
  {
    id: 'phase',
    label: 'Phase',
    src: '/single-cell/umap/phase.png?v=2026-10-26',
    title: 'UMAP colored by cell cycle phase',
    caption: 'Points are colored by G1, S, or G2/M.',
  },
  {
    id: 'phase-genotype',
    label: 'Phase, by genotype',
    src: '/single-cell/umap/phase_by_genotype.png?v=2026-10-26',
    title: 'UMAP by cell cycle phase, split by genotype',
    caption: 'KO and WT cultures are separate panels. The coloring is still G1, S, and G2/M. Genotype is the culture as loaded; * the WT cultures at 3 and 6 Gy had become knockout, so their cells sit in the knockout cloud.',
  },
  {
    id: 'dose-genotype',
    label: 'Dose, by genotype',
    src: '/single-cell/umap/dose_by_genotype.png?v=2026-10-26',
    title: 'UMAP by dose, split by genotype',
    caption: 'Colored by dose, 0 to 6 Gy. KO and WT cultures are separate panels. Genotype is the culture as loaded; * the WT cultures at 3 and 6 Gy had become knockout, so their cells sit in the knockout cloud.',
  },
  {
    id: 'each-dose',
    label: 'Each dose',
    src: '/single-cell/umap/each_dose.png?v=2026-10-26',
    title: 'Each dose in shared UMAP space, split by genotype',
    caption: 'Rows are KO and WT cultures, columns are doses 0 to 6 Gy, with the cell count in each panel. Every culture falls in a single cloud. Genotype is the culture as loaded; * the WT cultures at 3 and 6 Gy had become knockout, so their cells sit in the knockout cloud.',
  },
  {
    id: 'cdkn1a',
    label: 'CDKN1A',
    src: '/single-cell/umap/cdkn1a.png?v=2026-10-26',
    title: 'CDKN1A expression on UMAP',
    caption: 'KO and WT culture panels of the same embedding, colored by CDKN1A expression. Genotype is the culture as loaded; * the WT cultures at 3 and 6 Gy had become knockout, so their cells sit in the knockout cloud.',
  },
  {
    id: 'mki67',
    label: 'MKI67',
    src: '/single-cell/umap/mki67.png?v=2026-10-26',
    title: 'MKI67 expression on UMAP',
    caption: 'KO and WT culture panels of the same embedding, colored by MKI67 expression. Genotype is the culture as loaded; * the WT cultures at 3 and 6 Gy had become knockout, so their cells sit in the knockout cloud.',
  },
  {
    id: 'fate-phase',
    label: 'Fate, by phase',
    src: '/single-cell/umap/fate_by_phase.png',
    title: 'Cell fate labels on UMAP, faceted by cell cycle phase',
    caption: 'Facets are G1, S, and G2/M. Colors are apoptosis, survival, senescence, autophagy, and ambiguous. Drawn on an earlier UMAP run of the same cells, so its layout differs from the other plots; it does not use sample names.',
  },
  {
    id: 'phase-fate',
    label: 'Phase, by fate',
    src: '/single-cell/umap/cycle_by_fate.png',
    title: 'Cell cycle phase on UMAP, faceted by fate label',
    caption: 'Facets are the fate labels. Colors are G1, S, and G2/M. Drawn on an earlier UMAP run of the same cells, so its layout differs from the other plots; it does not use sample names.',
  },
  {
    id: 's-score',
    label: 'S score',
    src: '/single-cell/umap/s_score.png?v=2026-10-26',
    title: 'S.Score on UMAP',
    caption: 'Points are colored by the continuous S score.',
  },
  {
    id: 'g2m-score',
    label: 'G2/M score',
    src: '/single-cell/umap/g2m_score.png?v=2026-10-26',
    title: 'G2M.Score on UMAP',
    caption: 'Points are colored by the continuous G2/M score.',
  },
] as const

const FIGURES = [
  {
    src: '/single-cell/01_cell_cycle_by_genotype_dose.png?v=2026-10-26',
    title: 'KO cells are more often called G1 than WT after irradiation. Unirradiated, the difference is sequencing depth.',
    caption: 'One bar per culture as loaded, KO left and WT right. * The WT cultures at 3 and 6 Gy had become knockout by week 4, so their cells are KO and they are not a WT comparison. Cells with few genes detected default to G1, and KO libraries have more of them: matched for genes per cell, the KO excess is +1.0 points unirradiated and +8 to +14 at 0.003 to 0.3 Gy (Experiments, RPE1 Experiment 4, Cell states). Counts are in tables/cell_cycle_counts.csv.',
  },
  {
    src: '/single-cell/02_de_gene_counts.png?v=2026-10-26',
    title: 'Every dose and phase has 350 to 520 genes with |log2 fold change| > 1, split about evenly by direction.',
    caption: 'Counts of genes with |log2 fold change| > 1. Red is higher in KO. Blue is lower in KO. Full counts are in tables/de_counts_abs_log2fc_gt_1.csv.',
  },
  {
    src: '/single-cell/03_log2fc_correlation.png?v=2026-10-26',
    title: 'The knockout effect is nearly the same at every dose, including unirradiated (r = 0.86 to 0.97).',
    caption: 'Pearson correlation of KO-versus-WT log2 fold changes for genes tested at both doses. Matrices are in tables/log2fc_correlation_*.csv.',
  },
  {
    src: '/single-cell/06_recurrent_genes_abc.png?v=2026-10-26',
    title: 'The same genes are higher or lower in KO at every dose, in every phase.',
    caption: 'Log2 fold change at 0, 0.003, 0.03, and 0.3 Gy in each phase. The 8 strongest genes each way among the 110 that pass |log2 fold change| > 1 in the same direction in all 12 contrasts (tables/genes_shared_all_contrasts.csv).',
  },
  {
    src: '/single-cell/04_hallmark_nes_by_dose.png?v=2026-10-26',
    title: 'EMT, KRAS, TGF-beta, and apoptosis sets are higher in KO at every dose. MYC and E2F targets are lower at the irradiated doses.',
    caption: 'Hallmark GSEA. Red is higher in KO. A star marks adjusted p < 0.05. Selected NES values are in tables/hallmark_nes_selected.csv.',
  },
  {
    src: '/single-cell/05_abc_hallmark_nes.png?v=2026-10-26',
    title: 'Pooled over 0.003, 0.03, and 0.3 Gy, EMT, KRAS, TGF-beta, and apoptosis sets are higher in KO and MYC targets are lower.',
    caption: 'Preranked GSEA on the mean log2 fold change of genes tested at 0.003, 0.03, and 0.3 Gy. Black dots are adjusted p < 0.05. NES values are in tables/abc_hallmark_nes_selected.csv.',
  },
] as const

export default function ScrnaOverview() {
  const [umapId, setUmapId] = useState<(typeof UMAPS)[number]['id']>(UMAPS[0].id)
  const umap = UMAPS.find((item) => item.id === umapId) ?? UMAPS[0]

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-card p-4 space-y-2 text-sm">
        <p>
          RPE1 Experiment 4, PARSE 3′ single-cell RNA-seq, week 9. Each contrast is one KO culture
          versus one WT culture, within cell-cycle phase (G1, S, and G2/M). A positive log2 fold
          change, and a positive normalized enrichment score, means higher expression in the knockout
          than in wild type.
        </p>
        <p>
          Results were recomputed on 2026-10-21 after the Parse well-to-sample table was corrected
          against the lab&apos;s loading sheet. KO versus WT is available at 0, 0.003, 0.03, and
          0.3 Gy (doses 0, A, B, C). The wild-type cultures at 3 and 6 Gy (D, E) had become knockout
          before harvest, so those doses have no wild-type comparison.
        </p>
        <p>
          What is inside the G1 call, and whether p53 still reaches the division genes without p21:
          see the <Link to="/experiments/rpe1-exp4-cdkn1a/cell-states" className="text-primary hover:underline">Cell states</Link> page
          of RPE1 Experiment 4.
        </p>
        <p className="text-muted-foreground">
          Genes are ranked by fold change. The Wilcoxon test treats cells as replicates, so its
          adjusted p-value is not used as a significance star.
        </p>
      </div>

      <div className="rounded-lg border bg-card overflow-hidden">
        <div className="px-4 pt-4 space-y-3">
          <p className="font-medium">Same UMAP, different labels</p>
          <p className="text-sm text-muted-foreground">
            One embedding of the week 9 cells, redrawn on 2026-10-22 with the corrected sample
            labels. These buttons change the metadata coloring. The two fate plots use an earlier
            embedding.
          </p>
          <div className="flex flex-wrap gap-1" role="group" aria-label="UMAP metadata">
            {UMAPS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === umap.id}
                onClick={() => setUmapId(item.id)}
                className={item.id === umap.id
                  ? 'rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground'
                  : 'rounded-md border border-input px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground'}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <img src={umap.src} alt={umap.title} className="w-full h-auto" />
        <p className="px-4 pb-4 text-sm text-muted-foreground">
          <span className="text-foreground">{umap.title}.</span> {umap.caption}
        </p>
      </div>

      {FIGURES.map((figure) => (
        <figure key={figure.src} className="rounded-lg border bg-card overflow-hidden">
          <figcaption className="px-4 pt-4 space-y-1">
            <p className="font-medium">{figure.title}</p>
          </figcaption>
          <img src={figure.src} alt={figure.title} className="w-full h-auto" />
          <p className="px-4 pb-4 text-sm text-muted-foreground">{figure.caption}</p>
        </figure>
      ))}
    </div>
  )
}
