RPE1 Experiment 1 combines a complete five-dose, nine-week bulk RNA-seq series with an intentionally sparse DNA-seq subset. The RNA data support 45 irradiated-versus-weekly-control comparisons. Their strongest time-course feature needs an important qualification: the week-4 peak and week-5 fall are associated mainly with the behavior of the controls, not demonstrated as a burst and shutdown of transcription in irradiated cells.

## Design and samples

| Assay | Conditions | Collections and libraries | Experiment 1 total |
|---|---|---|---|
| Bulk RNA-seq | d0 and dA–dE | W1–W9, R1/R2 for every condition: 18 libraries per condition, plus one Day_0 library | 109 libraries |
| DNA-seq | d0 and dE only | W1 R1/R2, W4 R1 only, W9 R1/R2 for each condition | 10 libraries |

For RNA, every dose-week is compared with the **same-week d0 control**, with two irradiated and two control libraries. Day_0 is present in the combined matrices but is not the reference. There is no all-week pooled control and no dA–dD DNA series.

The experiment team clarified two points that the filenames alone could not establish:

- **R1/R2 are technical libraries**, not independent biological replicates.
- **The weekly collections are longitudinal cultures.** The existing per-week contrasts do not include a longitudinal blocking term, so the nine-week pattern is descriptive rather than a repeated-measures analysis.

RNA and DNA share dose/week/replicate labels, but no specimen-level crosswalk establishes that they came from the same cultures or aliquots. The relationship is nominal condition matching, not demonstrated multi-omic pairing.

### Dose labels

The page uses the project’s **nominal mGy/h** convention for dA–dE. The primary combine scripts record the numbers 0.001, 0.01, 0.1, 1, and 2 without units; the nominal-unit convention is therefore a display decision, not a claim that those scripts recorded mGy/h.

::dose-rates

The measured column is secondary evidence from `Study_RPE1_Recovery/actual_dose_rates.txt`. In particular, measured dA/dB/dC are 0.36/0.20/0.40 mGy/hr, so the three low arms should not be treated as cleanly separated, monotonically ordered exposures.

## RNA processing and differential expression

The existing outputs show STAR 2.7.11b alignment, featureCounts assignment, and TPM generation against GRCh38.p14. The combined count matrix has 50,006 gene-like rows and 109 samples; the TPM matrix has 48,021 rows, so the two matrices should be joined by gene identifier rather than row number.

The alignment summary covers all 109 libraries:

- input reads range from **24,007,842 to 40,107,963**;
- uniquely mapped percentages range from **86.99% to 90.13%**;
- no RNA sample-exclusion or QC-failure manifest was found.

There is no primary RNA PCA, sample-distance matrix, outlier review, or batch assessment. The page therefore makes no clustering or batch-correction claim.

The executed differential-expression engine was **pydeseq2 in Python**, not demonstrably the R DESeq2 package. Logs show size-factor normalization, dispersion estimation/MAP, LFC fitting, and Wald tests. The metadata contain only `Sample` and `Condition`; the exact pydeseq2 version, formula string, independent-filtering settings, and Cook's cutoff were not established. No shrunken-LFC output was found.

### DEG counts are substantial but not monotonic

::rpe1-exp1-deg-counts

Across all 45 contrasts there are **5,775 gene-contrast rows** at FDR < 0.05 and |log2FC| ≥ 1. These are not 5,775 unique genes: one gene can occur in several dose-week comparisons. Dose totals are dA 1,338, dB 853, dC 577, dD 1,263, and dE 1,744.

| Week | DEG rows summed over five doses |
|---|---:|
| W1 | 218 |
| W2 | 1,218 |
| W3 | 795 |
| W4 | 1,336 |
| W5 | 302 |
| W6 | 184 |
| W7 | 329 |
| W8 | 586 |
| W9 | 807 |

The dC_W3 result is a completed null contrast, not a missing sample: its four-sample metadata and 50,006-row result file exist, but it has zero genes at FDR < 0.05. More generally, neither dose order nor elapsed week alone explains the counts.

The numerical source for this chart is the current Campaign 1 summary table `RPE1_Campaigns_1-3_Summary/tables/deg_counts_by_campaign_dose_week.tsv`, checked against the complete primary table `Study_9Week_REP1_RNA/rpe1_9week_study_diffexp_deseq_vs_control_all.txt`.

## The week-4 peak is mainly a control phenomenon

::rpe1-exp1-control-check

At week 4, **62 genes** in the controls are more than 2-fold from the median control profile, compared with **1 gene** in irradiated samples relative to their own across-week median. At week 5 those values are 13 and 1. The direct irradiated-versus-control check gives 65 genes at W4 and 8 at W5.

The total DEG count falls from **1,336 at W4 to 302 at W5 (−77%)**. Read together, these checks do not support a headline claiming a week-4 burst of radiation-induced transcription. They are consistent with a control-specific biological change or a control-handling/schedule effect; RNA alone cannot distinguish those explanations. **The cause remains a scientist-review item for this page.**

Source: `RPE1_Campaigns_1-3_Summary/tables/control_vs_irradiated_week_check.tsv`.

## Pathway-level response and the week-4 sign flip

::rpe1-exp1-hallmark

The December Hallmark analysis used preranked GSEA with 1,000 permutations and MSigDB Hallmark 2020, ranking genes by mean log2FC over the five dose rates. Across the broader table, p53, TNF-α/NF-κB, inflammatory response, EMT, and hypoxia are enriched upward in most weeks, while E2F, G2-M, and Myc targets are generally enriched downward.

Week 4 is the exception in the selected view above: E2F Targets have NES **+1.891** (FDR 0.00149) and G2-M Checkpoint **+1.632** (FDR 0.00987). At W5, E2F returns to **−2.038** and G2-M to **−1.602**. Cholesterol homeostasis is −1.688 at W4 (FDR 0.0242).

These pathway results are descriptive and depend on the same weekly controls. The W4 proliferation-sign flip should therefore be read with the control check, not as standalone evidence of radiation-induced proliferation.

Source: `RPE1_Campaigns_1-3_Summary/tables/hallmark_gsea_all.tsv`. The interactive view shows selected NES snapshots; the source table is the complete result.

## DNA-seq: sparse by design, with non-equivalent outputs

The DNA folder contains ten Experiment 1 samples: five d0 controls and five dE irradiated libraries. W4 has only R1 for each condition. The experiment team confirmed that this sparse design was intentional; the files do not provide a further selection rationale.

Several workflows are present, and their record counts do **not** measure the same thing:

- **GATK/Funcotator:** minimap2 2.28 and GATK 4.5.0.0 Mutect2 were run per sample without a matched-normal `-I:normal` argument. The filtered VCFs and MAFs contain millions of records, similar in d0 and dE. These are not validated radiation-induced somatic mutation burdens.
- **DRAGEN:** the small derived tables report about 4.43–4.48 million post-filter variant records per sample. They are descriptive provider metrics, not normalized mutation rates.
- **RUFUS:** the current final files contain small mosaic-call sets and use all five d0 BAMs as controls. Their k-mer fields are not conventional read-based VAF measurements.
- **CNVkit:** 100 kb-bin depth and segmentation outputs exist for the five dE samples, using same-week/same-replicate d0 normals. The absence of d0 CNV calls was intentional because no matching normal was available.

### Current RUFUS final-call records

| Sample | Final VCF records | Provenance |
|---|---:|---|
| dE_W1_R1 | 1 | R1 final file; successful run log not verified |
| dE_W1_R2 | 0 | January 2026 final call set |
| dE_W4_R1 | 5 | January 2026 final call set |
| dE_W9_R1 | 84 | R1 final file; successful run log not verified |
| dE_W9_R2 | 87 | January 2026 final call set |

It is reasonable to say that the current files contain more final mosaic-call records at W9 than at W1/W4 for these examined dE samples. It is not reasonable to call this a statistically established mutation-burden increase: there is one W4 sample, different run generations, no callable-genome normalization, and no replicate-aware test. The October R1 outputs remain **provenance-incomplete pending scientist verification**.

The January 2026 cross-experiment signature compilation includes only dE_W1_R2, dE_W4_R1, and dE_W9_R2:

| Sample | Total SBS96 mutations | Leading assignments | Cosine similarity |
|---|---:|---|---:|
| dE_W1_R2 | 0 | All zero | — |
| dE_W4_R1 | 9 | SBS9 5; SBS5 2; SBS10a 2 | 0.674 |
| dE_W9_R2 | 116 | SBS18 56; SBS5 38; SBS20 14; SBS2 8 | 0.868 |

The zero row for dE_W1_R2 was added by the summary script, although its final RUFUS VCF is indeed header-only. These low-count assignments are descriptive and do not establish a radiation signature.

### Copy-number segment records

| Sample | Segments | cn0 | cn1 | cn2 | cn3 |
|---|---:|---:|---:|---:|---:|
| dE_W1_R1 | 122 | 0 | 5 | 117 | 0 |
| dE_W4_R1 | 59 | 1 | 9 | 49 | 0 |
| dE_W9_R2 | 106 | 0 | 6 | 93 | 7 |

Most segments are copy-number 2. These are segment records, not independent CNV events or a validated irradiated-versus-control burden comparison.

No existing RNA–DNA statistical integration was found. The page does not claim an expression–mutation association, a DNA dose-response, or a nine-week DNA time course.

## Interpretation limits and source map

- **Current RNA result:** `Study_9Week_REP1_RNA/rpe1_9week_study_diffexp_deseq_vs_control_all.txt` contains all 45 contrasts. The older 41-contrast table is not the source for this page.
- **RNA design evidence:** `Study_9Week_REP1_RNA/ConditionDiffexp/*/work/study_*/metadata.txt` records the four libraries and same-week control for each contrast.
- **Current pathway/control summaries:** `RPE1_Campaigns_1-3_Summary/tables/`.
- **DNA calls and signatures:** `Study_9Week_RPE1_DNA/Rufus/` and `RPE1_All_Sigprofiler/`.
- **CNV outputs:** `RPE1_All_CopyNumbers/`.
- **Dosimetry:** the nominal display is paired with secondary measured values from `Study_RPE1_Recovery/actual_dose_rates.txt`.

The compact page values were transcribed from the 2026-12-15 read-only analysis audit. No pipelines, statistical tests, or new RNA/DNA analyses were run for this page.

## Open questions for scientist review

1. What explains the week-4 control shift: handling, feeding, density, harvest timing, or a biological control-specific change?
2. Which successful commands produced the October R1 RUFUS final VCFs, and should those calls remain in the experiment narrative?
3. Which DNA output is the intended biological readout, given the non-equivalent GATK, DRAGEN, RUFUS, and CNVkit results?

For gene-level and mutation-level exploration across experiments, use the linked **Gene Explorer** and **DNA Mutations** tools rather than treating this narrative page as a lookup table.