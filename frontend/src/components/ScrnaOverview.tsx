import { useState } from 'react'

const UMAPS = [
  {
    id: 'phase',
    label: 'Phase',
    src: '/single-cell/umap/phase.png',
    title: 'UMAP colored by cell cycle phase',
    caption: 'Points are colored by G1, S, or G2/M.',
  },
  {
    id: 'phase-genotype',
    label: 'Phase, by genotype',
    src: '/single-cell/umap/phase_by_genotype.png',
    title: 'UMAP by cell cycle phase, split by genotype',
    caption: 'KO and WT are separate panels. The coloring is still G1, S, and G2/M.',
  },
  {
    id: 'dose-genotype',
    label: 'Dose, by genotype',
    src: '/single-cell/umap/dose_by_genotype.png',
    title: 'UMAP by dose, split by genotype',
    caption: 'Doses are 0, A, B, C, D, and E. KO and WT are separate panels.',
  },
  {
    id: 'each-dose',
    label: 'Each dose',
    src: '/single-cell/umap/each_dose.png',
    title: 'Each dose in shared UMAP space, split by genotype',
    caption: 'Rows are KO and WT. Columns are doses 0, A, B, C, D, and E. Points are one color.',
  },
  {
    id: 'cdkn1a',
    label: 'CDKN1A',
    src: '/single-cell/umap/cdkn1a.png',
    title: 'CDKN1A expression on UMAP',
    caption: 'Two panels of the same embedding, colored by CDKN1A expression.',
  },
  {
    id: 'mki67',
    label: 'MKI67',
    src: '/single-cell/umap/mki67.png',
    title: 'MKI67 expression on UMAP',
    caption: 'Two panels of the same embedding, colored by MKI67 expression.',
  },
  {
    id: 'fate-phase',
    label: 'Fate, by phase',
    src: '/single-cell/umap/fate_by_phase.png',
    title: 'Cell fate labels on UMAP, faceted by cell cycle phase',
    caption: 'Facets are G1, S, and G2/M. Colors are apoptosis, survival, senescence, autophagy, and ambiguous.',
  },
  {
    id: 'phase-fate',
    label: 'Phase, by fate',
    src: '/single-cell/umap/cycle_by_fate.png',
    title: 'Cell cycle phase on UMAP, faceted by fate label',
    caption: 'Facets are the fate labels. Colors are G1, S, and G2/M.',
  },
  {
    id: 's-score',
    label: 'S score',
    src: '/single-cell/umap/s_score.png',
    title: 'S.Score on UMAP',
    caption: 'Points are colored by the continuous S score.',
  },
  {
    id: 'g2m-score',
    label: 'G2/M score',
    src: '/single-cell/umap/g2m_score.png',
    title: 'G2M.Score on UMAP',
    caption: 'Points are colored by the continuous G2/M score.',
  },
] as const

const FIGURES = [
  {
    src: '/single-cell/01_cell_cycle_by_genotype_dose.png',
    title: 'KO wells at A, B, and C are enriched for G1. Dose D is not.',
    caption: 'Left bar of each pair is KO and right bar is WT. Asterisks mark doses whose WT well contains KO cells.',
  },
  {
    src: '/single-cell/02_de_gene_counts.png',
    title: 'Doses A, B, and C have a few hundred genes with |log2 fold change| > 1. Dose E has almost none.',
    caption: 'Counts of genes with |log2 fold change| > 1. Red is higher in KO. Blue is lower in KO. Full counts are in tables/de_counts_abs_log2fc_gt_1.csv.',
  },
  {
    src: '/single-cell/03_log2fc_correlation.png',
    title: 'Log2 fold changes at A, B, and C are highly correlated. Dose D G1 and dose E are not.',
    caption: 'Pearson correlation of KO-versus-WT log2 fold changes for genes tested at both doses. Matrices are in tables/log2fc_correlation_*.csv.',
  },
  {
    src: '/single-cell/06_recurrent_genes_abc.png',
    title: 'The same genes are higher or lower in KO at the clean doses, in every phase.',
    caption: 'Log2 fold change at doses A, B, and C. Values are in tables/recurrent_genes_clean_doses.csv.',
  },
  {
    src: '/single-cell/04_hallmark_nes_by_dose.png',
    title: 'At A, B, and C, EMT and signaling gene sets are higher in KO. MYC and E2F targets are lower. Doses D and E reverse the proliferation sets.',
    caption: 'Hallmark GSEA. Red is higher in KO. A star marks adjusted p < 0.05. Selected NES values are in tables/hallmark_nes_selected.csv.',
  },
  {
    src: '/single-cell/05_abc_hallmark_nes.png',
    title: 'The intersection keeps the clean-dose direction.',
    caption: 'Preranked GSEA on the mean log2 fold change of genes tested at A, B, and C. Black dots are adjusted p < 0.05. NES values are in tables/abc_hallmark_nes_selected.csv.',
  },
] as const

export default function ScrnaOverview() {
  const [umapId, setUmapId] = useState<(typeof UMAPS)[number]['id']>(UMAPS[0].id)
  const umap = UMAPS.find((item) => item.id === umapId) ?? UMAPS[0]

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-card p-4 space-y-2 text-sm">
        <p>
          RPE1 Experiment 4, PARSE 3′ single-cell RNA-seq, week 9. Each contrast is one KO well
          versus one WT well, scored for cell-cycle phase (G1, S, and G2/M). A positive log2 fold
          change, and a positive normalized enrichment score, means higher expression in the knockout
          than in wild type.
        </p>
        <p>
          Doses 0, D, and E are mixed wells: the nominal WT well contains KO cells. Doses A, B, and C
          are the clean contrasts.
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
            One embedding of the week 9 cells. These buttons change the metadata coloring.
            No figure is colored by sample or well name.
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
