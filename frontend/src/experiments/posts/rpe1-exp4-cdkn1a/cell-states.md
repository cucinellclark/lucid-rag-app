**Week 9 single cell: the damage signal is on, but in G1 the brake follows it less closely without p21.**

## In one minute

After nine weeks of chronic irradiation at about 0.4–0.9 mGy/h, p21-knockout cells still switch on their p53 damage genes. In wild-type G1 cells, the more p53 activity a cell has, the further its division genes are switched off, and irradiation tightens that link. In knockout G1 cells the link is looser, at every dose including unirradiated. That fits p21 connecting p53 to the brake on division. Whether irradiation widens the KO–WT gap is not settled: across reasonable analysis choices, the part specific to irradiation ranges from zero to small. At the two high dose rates (dI, dJ), where only knockout cells exist, the link is at full strength, so other routes can do the job when damage is heavier. The effect is small, rests on one culture per condition, and KO and WT are single clones. Treat it as a lead to test at the bench.

| Finding | How sure |
|---|---|
| Unirradiated, KO cells are not more often in G1 than WT. The earlier result was a sequencing artifact | **Solid** |
| Under low-dose-rate irradiation, KO has 8–14 points more G1 cells, and they look like ordinary G1 cells | **Likely**; needs flow cytometry to confirm |
| The p53 damage response is still on at week 9 and rises with dose rate in both genotypes | **Solid** |
| In G1, division genes follow p53 activity less closely in KO than in WT, at every dose | **Lead** |
| Irradiation widens that KO–WT gap | **Not robust**: 0 to +0.03 depending on analysis choices |
| At dI and dJ the link is as strong in KO cultures as in WT at low rates, or stronger | **Likely** |
| Whether a separate quiescent (G0) or senescent group of cells exists | **Can't tell from this data** |

**Correction.** The single-cell Overview (figure 01) and earlier slides showed more G1 cells in KO at every dose. Unirradiated, that difference comes from KO libraries having more cells with few genes detected, and it disappears when cells are matched for that.

**Update, 30 October 2026.** An earlier version of this page said the KO–WT difference in Finding 4 appears only under irradiation. Rechecks with a continuous cell-cycle position show the looser link in KO at every dose; the part specific to irradiation is not robust (see “How sure are we?”).

## The question

p53 senses DNA damage. One of its main ways to stop the cell cycle in G1 is p21: p21 inhibits the CDKs and engages the DREAM complex, which switches off the genes a cell needs to divide. With p21 knocked out, does chronic radiation still reach those division genes?

![Pathway schematic: DNA damage, p53, p21, DREAM, division genes switched off; p21 crossed out in the knockout](/single-cell/cell-states/fig1_pathway.svg)

*Figure 1. What we measure. p21 RNA cannot be used: the knockout is a cut-site edit, and the edited transcript is still made. So we read p53 activity from 36 of its target genes and the brake from 953 genes DREAM switches off, and ask how tightly the second follows the first, cell by cell.*

## What was measured

Single-cell RNA-seq (Parse), one harvest at week 9, 164,567 cells, a median of 4,610 genes detected per cell. Each cell is a snapshot. Its cell-cycle phase is called from cell-cycle gene expression, not DNA content, and **"G1" means any cell that does not score as S or G2/M.** So "G1" can also hold resting (G0), slowly cycling, senescent, and poorly captured cells.

Irradiation was chronic. The doses are dose rates:

::dose-rates

Older slides and analysis files label these 0.003, 0.03, 0.3, 3, and 6 Gy. Those are nominal labels. By measured rate, dF, dG, and dH are close to one another (0.43–0.90 mGy/h), and dF is slightly higher than dG.

The WT cultures at dI and dJ had become knockout by week 4: bulk RNA at the cut site shows them switching from wild type to more than 99% knockout between weeks 3 and 4. There is no WT comparison at those two rates. They still appear below, as **"Loaded as WT, KO by week 4"**, so each of those rates has two independent knockout cultures.

| Condition | Culture | Cells | G1 cells | % G1 |
|:--|:--|--:|--:|--:|
| d0 · unirradiated | WT | 12,970 | 7,356 | 56.7 |
| d0 · unirradiated | KO | 11,590 | 7,166 | 61.8 |
| dF · 0.53 mGy/h | WT | 16,681 | 9,771 | 58.6 |
| dF · 0.53 mGy/h | KO | 13,758 | 10,811 | 78.6 |
| dG · 0.43 mGy/h | WT | 12,730 | 7,576 | 59.5 |
| dG · 0.43 mGy/h | KO | 13,450 | 9,911 | 73.7 |
| dH · 0.90 mGy/h | WT | 16,468 | 10,557 | 64.1 |
| dH · 0.90 mGy/h | KO | 14,279 | 11,108 | 77.8 |
| dI · 3.92 mGy/h | KO | 14,053 | 3,965 | 28.2 |
| dI · 3.92 mGy/h | Loaded as WT, KO by week 4 | 13,464 | 10,225 | 75.9 |
| dJ · 8.23 mGy/h | KO | 13,708 | 7,876 | 57.5 |
| dJ · 8.23 mGy/h | Loaded as WT, KO by week 4 | 11,416 | 5,882 | 51.5 |

## Finding 1: "more G1 in KO" is partly a sequencing artifact

![Share of cells called G1 against genes detected per cell, one panel per condition](/single-cell/cell-states/fig2_g1_by_depth.png)

*Figure 2. Cells with fewer genes detected are called G1 more often in every culture. Unirradiated, KO and WT lie on the same curve; under low-dose-rate irradiation, KO sits above WT at every depth. Fifths of genes per cell: 666–3,667; 3,668–4,291; 4,292–4,971; 4,972–5,968; 5,969–15,338. Shaded panels have no WT culture.*

A cell with little RNA captured scores low on every cell-cycle gene set, so it falls into "G1" by default. The KO libraries have more of those cells. Comparing cells with the same number of genes detected:

| Condition | WT % G1 | KO % G1 | KO − WT | KO − WT, matched for genes per cell |
|:--|--:|--:|--:|--:|
| d0 · unirradiated | 56.7 | 61.8 | +5.1 | +1.0 |
| dF · 0.53 mGy/h | 58.6 | 78.6 | +20.0 | +13.6 |
| dG · 0.43 mGy/h | 59.5 | 73.7 | +14.2 | +7.6 |
| dH · 0.90 mGy/h | 64.1 | 77.8 | +13.7 | +8.5 |

Unirradiated, the excess is gone once depth is matched. Under irradiation, 8–14 points remain. Part of the depth effect is real biology (cycling cells carry more RNA), so matching removes a little true signal too.

The two dI cultures differ sharply: the KO culture has 28% G1 cells and the "loaded as WT" culture 76%, even though both are knockout. Culture history matters as much as genotype here.

**How sure:** solid for d0. Likely for dF–dH, since each condition is one culture. Flow cytometry with EdU and DNA content on the same cultures would settle it without RNA-based phase calls.

## Finding 2: the extra G1 cells look like ordinary G1 cells

![Distributions of G1/S and DREAM-target gene levels in G1 cells, WT vs KO, with S-phase cells as reference](/single-cell/cell-states/fig3_inside_g1.png)

*Figure 3. Inside G1, KO and WT cells look the same, and there is no separate arrested group. Both scales run from 0 (typical G1 cell) to 100 (typical S-phase cell). Cells from dF, dG, and dH pooled; KO and WT matched for genes per cell.*

If the extra KO G1 cells were a resting or senescent population, we would expect a second peak below the main G1 peak, or a KO-specific tail. There is neither. The small differences between KO and WT G1 cells (slightly lower translation genes and higher secreted-factor genes in KO) are the same at d0 as under irradiation, so they most likely reflect the KO clone, not a radiation-induced state.

**How sure:** can't tell. RNA at this depth (median 4,610 genes per cell) does not separate G0 from G1. p-RB staining, a CDK2 activity sensor, or a G0-specific gene panel would.

## Finding 3: the damage signal is still on at week 9

![p53 target-gene activity and MDM2 by condition and culture](/single-cell/cell-states/fig4_p53_by_dose.png)

*Figure 4. p53 target genes rise with dose rate in both genotypes. Top: median and middle half of cells for 36 p53 target genes (CDKN1A and cell-cycle genes excluded), 0 = typical unirradiated WT cell. Bottom: MDM2 alone, mean and 95% interval. All cells, corrected for genes per cell. Shaded: no WT culture.*

p53 is intact in the knockout and still responds after nine weeks. At dF–dH the shift is small: the median cell moves 0.02–0.05 units and MDM2 rises from about 0.7 to 0.8–0.9. At dI and dJ it is clear: 0.16–0.26 units, MDM2 1.2–1.4. The two knockout cultures at each high rate agree closely. Even the edited CDKN1A transcript rises at dI and dJ.

**How sure:** solid. The rise is seen in many genes and in both genotypes.

## Finding 4: in G1, division genes follow the p53 signal less closely without p21, at every dose

![Division-gene level in G1 cells against p53-activity tenth, one panel per condition](/single-cell/cell-states/fig5_p53_vs_division_genes.png)

*Figure 5. G1 cells in each condition are split into tenths by p53 activity (1 = lowest, 10 = highest). The y-axis is division-gene level, 0 = typical G1 cell, 100 = typical S-phase cell. Lines are means with 95% intervals. Cells are matched for genes per cell within each condition. Shaded: no WT; both cultures are knockout.*

**How to read it.** In wild type, G1 cells with more p53 activity have their division genes further off. The line slopes down. Under low-dose-rate irradiation (dF, dG, dH) the WT line is steeper than unirradiated, and the KO line stays nearly flat until the top tenths. From the lowest to the highest tenth of p53 activity, division genes drop:

- **WT:** 3.0 points unirradiated, then 6.4, 6.7, and 5.8 at dF, dG, and dH.
- **KO:** 2.8, then 2.6, 3.8, and 3.7.

On the scale, 100 points is the whole difference between a typical G1 and a typical S-phase cell. These are small shifts within G1, not cells being stopped outright.

Part of the steeper WT line under irradiation is composition: KO has about half as many just-divided early-G1 cells (3–4% vs 5–7%), and those cells still carry the most division-gene expression. Unirradiated, the two drops are similar (3.0 vs 2.8), but the correlations in Figure 6 already differ (−0.11 vs −0.07).

At dI and dJ, both knockout cultures show a steep line. At dI the KO culture's line is the steepest in the experiment, with a 12.4-point drop. This culture also has unusually few G1 cells (28%), and its low-p53 G1 cells sit higher on the scale (about 15) than in any other culture, so more of its G1 cells are partway toward S. When the dose rate is high, something other than p21 links p53 to the division genes.

![Link strength by condition, G1 large, S and G2/M small, with wells as dots](/single-cell/cell-states/fig6_coupling_by_condition.png)

*Figure 6. The same link, summarized as a correlation per culture (more negative = division genes follow p53 more tightly). Large points: all G1 cells in the culture, with 95% bootstrap interval. Small points: individual wells, which are technical replicates of one culture. Bottom: S and G2/M. There, even in WT, more p53 activity does not go with repressed cell-cycle genes, so the brake pattern is a G1 feature. Shaded: no WT.*

| Condition | Comparison culture | Comparison, r (95% interval) | KO, r (95% interval) | Difference | Drop, lowest→highest tenth (comparison / KO) |
|:--|:--|:--|:--|--:|:--|
| d0 · unirradiated | WT | −0.11 (−0.14 to −0.09) | −0.07 (−0.10 to −0.05) | +0.04 | 3.0 / 2.8 |
| dF · 0.53 mGy/h | WT | −0.18 (−0.20 to −0.16) | −0.10 (−0.12 to −0.08) | +0.09 | 6.4 / 2.6 |
| dG · 0.43 mGy/h | WT | −0.19 (−0.21 to −0.17) | −0.12 (−0.14 to −0.09) | +0.08 | 6.7 / 3.8 |
| dH · 0.90 mGy/h | WT | −0.16 (−0.18 to −0.15) | −0.11 (−0.14 to −0.10) | +0.05 | 5.8 / 3.7 |
| dI · 3.92 mGy/h | Loaded as WT, KO by wk 4 | −0.15 (−0.17 to −0.12) | −0.28 (−0.31 to −0.26) | −0.14 | 5.4 / 12.4 |
| dJ · 8.23 mGy/h | Loaded as WT, KO by wk 4 | −0.18 (−0.20 to −0.15) | −0.19 (−0.22 to −0.16) | −0.01 | 8.1 / 7.8 |

### How big is it?

Small. Even in WT, p53 activity accounts for at most about 4% of the cell-to-cell variation in division genes within G1 (r² ≈ 0.035 at r = −0.19). The KO−WT difference in correlation is +0.04 unirradiated and 0.05–0.09 at dF–dH.

### How sure are we?

- **For it:**
  - The pattern holds for three different p53 gene lists and two scoring methods (18 of 18 irradiated comparisons; technical details below).
  - KO is looser than WT at every dose in every variant, including four rechecks with a continuous cell-cycle position (table below).
  - The brake pattern (more p53, division genes further off) is a G1 feature; S and G2/M do not show it in either genotype.
  - Wells agree: at dF and dG every KO well is looser than every WT well.
  - dF, dG, and dH are close in measured dose rate, so the three conditions act almost as three repeats of one low dose rate, and the effect appears in all three.
- **Against:**
  - There is one culture per genotype at each rate. Swapping the KO and WT labels between cultures is the only real test this design allows. Its smallest possible p-value is 0.125, and the result reaches it, which is as far as n = 1 can go.
  - KO and WT are single clones, and the KO–WT difference is present unirradiated, so a clone difference cannot be ruled out.
  - Whether irradiation widens the gap depends on analysis choices (0 to +0.03; table below).

**Rechecks with a continuous cell-cycle position** (tricycle), KO − WT correlation in G1, curated p53 core:

| G1 defined by | Cells compared at the same cycle position | d0 | dF / dG / dH | Part specific to irradiation |
|---|---|--:|---|--:|
| Seurat phase call (as above) | no | +0.048 | +0.093 / +0.056 / +0.043 | +0.016 |
| Seurat phase call | yes | +0.045 | +0.073 / +0.037 / +0.025 | 0.000 |
| tricycle position | no | +0.042 | +0.066 / +0.076 / +0.061 | +0.025 |
| tricycle position | yes | +0.029 | +0.040 / +0.043 / +0.030 | +0.009 |

Cycle position is estimated from cell-cycle genes, so comparing cells at the same position partly holds the outcome fixed; those rows are a lower bound. Values differ slightly from the table above because depth is corrected within G1 only.

### What it does not show

It does not show that KO cells fail to arrest, nor anything about p21 protein or CDK activity, nor cause and effect. It is a correlation within a snapshot.

## What would decide it

| Experiment | Readout | Expected if p21 links p53 to the G1 brake | Effort |
|---|---|---|---|
| Flow cytometry: EdU pulse + DNA content, same cultures | True G1, S, G2 fractions | Confirms or removes the KO G1 excess at dF–dH (Finding 1) | Low |
| Immunofluorescence: p53 or MDM2 + p-RB (S807/811) + EdU, quantified per cell | p53 level against RB phosphorylation in G1 | WT: high-p53 G1 cells are p-RB low and EdU negative. KO at dF–dH: much weaker relationship | Medium |
| Independent cultures, three per genotype per dose rate | The same analysis with real biological replicates | The KO−WT difference reproduces across cultures | Medium to high |
| Second KO clone, or dox-inducible p21 added back to the KO | Link restored by add-back; reproduced in another clone | Separates p21 from clone effects | High |
| Acute positive control: one dose of 2–5 Gy, harvest at 24 h | The link under strong acute damage | Strong in WT, weak in KO; calibrates the chronic result | Medium |
| Live CDK2 sensor (DHB) with or without a p53 reporter | Share of daughter cells that stay CDK2-low after mitosis | KO loses the CDK2-low state (Min & Spencer, PLoS Biol 2019) | High |

## Questions for the lab

- Does Experiment 4 use the Recovery-study dosimetry (dF–dJ measured 0.53, 0.43, 0.90, 3.92, 8.23 mGy/h)? Were cells harvested while irradiation was ongoing?
- How confluent was each culture at harvest, and how long since the last passage? Contact inhibition pushes cells into G0 and could produce G1 differences between cultures, including the large gap between the two dI cultures.
- Is there week-9 flow cytometry or imaging for these cultures?
- Are frozen stocks of these cultures, or other KO or WT clones, available?

## Technical details

**Gene sets.** CDKN1A and every cell-cycle gene (Fischer G1/S, G2/M, and DREAM lists; Seurat 2019 S and G2/M lists) were removed from each p53 list, so the p53 score cannot follow cell-cycle position by construction. The DREAM list had p53 targets removed.

| Score | Source | Genes used |
|---|---|--:|
| p53, curated core | Canonical direct targets from [Fischer 2017, Oncogene](https://doi.org/10.1038/onc.2016.502), recalled rather than copied from the paper | 36 |
| p53, Fischer list | [FISCHER_DIRECT_P53_TARGETS_META_ANALYSIS](https://www.gsea-msigdb.org/gsea/msigdb/human/geneset/FISCHER_DIRECT_P53_TARGETS_META_ANALYSIS.html) | 294 |
| p53, Hallmark | [HALLMARK_P53_PATHWAY](https://www.gsea-msigdb.org/gsea/msigdb/human/geneset/HALLMARK_P53_PATHWAY.html) | 184 |
| Division genes | [FISCHER_DREAM_TARGETS](https://www.gsea-msigdb.org/gsea/msigdb/human/geneset/FISCHER_DREAM_TARGETS.html), from [Fischer et al. 2016, NAR](https://doi.org/10.1093/nar/gkw523) | 953 |
| G1/S genes | [FISCHER_G1_S_CELL_CYCLE](https://www.gsea-msigdb.org/gsea/msigdb/human/geneset/FISCHER_G1_S_CELL_CYCLE.html) | 198 |

Each cell's score is the mean of per-gene z-scores. Seurat AddModuleScore gives the same answer.

**Genes per cell.** Every score depends on how many genes were caught in a cell, and KO libraries have more low-depth cells. Adding depth as a regression covariate was not enough: the G1 relationship changed sign without it, and with it the KO slopes shrank toward zero in every phase, a regression-dilution artifact. Instead, each score has the average of cells in the same phase and the same depth percentile subtracted. KO and comparison cells are then subsampled within each condition, phase, and 5% depth band so both have the same depth distribution, and the link is measured as a correlation, which does not depend on scale.

![Heatmap of KO minus WT correlation, six method variants, three phases, four conditions](/single-cell/cell-states/fig7_robustness_heatmap.png)

*Figure 7. In every method variant the KO link is looser in irradiated G1; at d0 the variants range from −0.02 to +0.04, and the later rechecks put d0 at +0.03 to +0.05. S and G2/M do not show the G1 pattern. Red: the KO link is looser than WT. d0–dH only, since WT is needed.*

KO − WT correlation in G1 (positive = KO looser):

| p53 list | Scoring | d0 | dF | dG | dH |
|---|---|--:|--:|--:|--:|
| Curated core | mean z | +0.039 | +0.086 | +0.076 | +0.050 |
| Fischer list | mean z | +0.009 | +0.063 | +0.099 | +0.037 |
| Hallmark | mean z | −0.013 | +0.031 | +0.101 | +0.026 |
| Curated core | AddModuleScore | +0.028 | +0.088 | +0.072 | +0.053 |
| Fischer list | AddModuleScore | −0.009 | +0.084 | +0.089 | +0.040 |
| Hallmark | AddModuleScore | −0.017 | +0.052 | +0.109 | +0.043 |

**Statistics.**

- Intervals are 500 bootstrap resamples of cells within a culture, and wells are technical replicates. Neither captures culture-to-culture variation.
- At the culture level, swapping the KO and WT labels within each condition gives p = 0.125 for dF–dH in every variant, the smallest value 8 relabelings allow.
- For "irradiated minus unirradiated", 16 relabelings give p = 0.0625–0.31 depending on the variant, and rechecks with a continuous cell-cycle position put that difference at 0 to +0.03.

![Per-gene link with division genes, WT vs KO, 40 curated p53 targets](/single-cell/cell-states/fig8_per_gene.png)

*Figure 8. Most p53 target genes show the same weakening; no single gene drives it. Of the 27 genes with a clear link in WT (r below −0.02, G1 cells, dF–dH), 21 are looser in KO. Includes four curated genes that were left out of the score because they are also cell-cycle genes.*

**Code and runs.** In `/home/ac.cucinell/LUCID/SingleCellRNASeqAnalysis_RPE12026`:

- `g1_state_scoring.R` (Slurm 21266028)
- `p53_dream_robustness_scoring.R` (Slurm 21266135)
- `p53_dream_robustness_stats.py`
- `make_cell_state_web_assets.py`
- write-up: `G1_STATES_summary.md`

**Downloads:** [link strength per culture and phase](/single-cell/cell-states/coupling_by_culture.csv) · [division-gene drop per culture](/single-cell/cell-states/division_gene_drop.csv) · [all method variants](/single-cell/cell-states/p53_dream_matched_corr.csv) · [permutation tests](/single-cell/cell-states/p53_dream_matched_corr_permutation.csv) · [per-gene links](/single-cell/cell-states/per_gene_coupling.csv) · gene sets: [first pass](/single-cell/cell-states/gene_sets_used.csv), [robustness](/single-cell/cell-states/p53_dream_gene_sets.csv)

## Glossary

- **Genes per cell (sequencing depth):** how many different genes were detected in a cell. Low-depth cells carry less information and score low on everything.
- **Gene-set score:** how switched on a group of genes is in one cell, relative to all cells.
- **Phase call:** G1, S, or G2/M, assigned from cell-cycle gene expression. "G1" is the default for cells that score low on both S and G2/M genes.
- **G0:** a resting state outside the cycle. RNA at this depth does not separate it from G1.
- **DREAM complex:** a repressor complex (p130/p107, E2F4, and the MuvB core) that switches off division genes in G0/G1. p53 engages it through p21.
- **Correlation (r):** how tightly two measurements move together across cells, from −1 to 1. Here negative means more p53 activity goes with lower division genes.
- **Technical vs biological replicate:** wells split from one culture are technical replicates; independent cultures are biological replicates. This experiment has one culture per condition.
- **Clone effect:** differences that come from the particular single-cell clone used for KO or WT, not from the gene itself.
