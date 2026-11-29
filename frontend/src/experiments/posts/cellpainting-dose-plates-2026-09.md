Three 96-well plates of RPE-1 cells were treated with an etoposide dose series and stained for DNA-damage markers: plate 1 for H2AX, plate 2 for 53BP1, and plate 3 for both. Each plate also tests three antibody dilutions. This post shows what the images look like at each dose, what the automated foci counts say, and where the counts stop tracking damage.

## Design

| Rows | Plate 1 | Plate 2 | Plate 3 |
|---|---|---|---|
| A–B | No antibody | No antibody | No antibody |
| C–D | H2AX 1:50 | 53BP1 1:50 | H2AX + 53BP1 1:50 |
| E–F | H2AX 1:100 | 53BP1 1:100 | H2AX + 53BP1 1:100 |
| G–H | H2AX 1:500 | 53BP1 1:500 | H2AX + 53BP1 1:500 |

Every row pair carries the same treatments: etoposide at 0.1, 1, 10, 50, and 100 µM, a 0 µM negative control, and wells of 0.1% and 1.5% DMSO. The 0 µM wells are the reference for every comparison. The DMSO wells are vehicle checks and are not points on the dose curve.

Plates were imaged on an Opera Phenix at 20× (0.59 µm per pixel), four fields per well, and one focal plane (p03) was used for every site. Hoechst defines the nucleus. Foci are counted only inside the nucleus. The run found 73,709 nuclei: 26,463 on plate 1, 19,441 on plate 2, and 27,805 on plate 3.

::cellpainting-fields{plate=P3 dilution=1:100}

## Foci peak at 1 µM, then fall

On every plate the well median foci count rises from 0–2 per nucleus at 0 µM to a peak at 1 µM: 3–5 H2AX foci and 5–7 53BP1 foci. 10 µM is close to the peak. At 50 and 100 µM the count drops back to 0–2.

::cellpainting-dose{plate=P3 metric=foci}

The three antibody dilutions give about the same counts. What the dilution changes is how much of the nucleus fills in, which shows up in the next two measures.

## The fall is not less damage

Switch the chart to **Intensity**. H2AX nuclear intensity keeps rising past 10 µM. On plate 1 at 1:50 it goes from 2.2× background at 0 µM to 12× at 100 µM, and the fraction of nuclei flagged pan-nuclear goes from 0.15 to 0.97. The foci merge into a filled nucleus, and a filled nucleus has few separable spots. Above 10 µM, H2AX intensity or the pan-nuclear fraction tracks dose. The foci count does not.

53BP1 behaves differently. Its intensity peaks at 1 µM and is back near the 0 µM level by 100 µM, and 53BP1 nuclei do not fill in the way H2AX nuclei do.

The gallery below shows this directly. Each column is a treatment and each row is a percentile of H2AX intensity in that treatment, so the bottom row is the brightest tenth. At 1 µM both markers are spotted. At 50 and 100 µM, H2AX is a solid nucleus and 53BP1 is dim.

::cellpainting-nuclei{plate=P3 dilution=1:100 channel=both}

## The 53BP1 pan-nuclear flag tracks the antibody, not damage

At 1:50, 30–70% of 53BP1 nuclei are flagged pan-nuclear even at 0 µM, and the fraction does not rise with dose. At 1:500 it is under 15% everywhere. The flag picks up diffuse nuclear staining at high antibody concentration. It should not be read as a damage call for 53BP1.

## H2AX and 53BP1 overlap only where both have foci

On plate 3, switch the chart to **Overlap**. The well median Jaccard index between the H2AX and 53BP1 foci masks is 0.16–0.23 at 1 and 10 µM and 0 at every other dose. This is overlap of mask area, not a count of foci present in both channels. At 50 and 100 µM there are too few 53BP1 foci to overlap.

## Other things to know

- **Cell loss.** A well at 0 µM has about 335 nuclei; at 1 µM and above it has about 195. The higher doses are measured on the cells that stayed attached.
- **Vehicle wells.** 0.1% DMSO looks like 0 µM. 1.5% DMSO has a median of 0 foci and slightly lower H2AX intensity than 0 µM.
- **Split nuclei.** At 10 µM several of the gallery's nuclei are one half of a two-lobed nucleus that the mask cut in two. These are likely mitotic cells. The [53BP1 Classification](/cellpainting/53bp1) review is collecting calls on cases like this.
- **H2AX-channel signal without antibody on plate 1.** The plate 1 no-antibody wells reach 5–6× background in the H2AX channel at 50–100 µM, and 72–88% of their nuclei are flagged pan-nuclear. The same wells on plate 3 reach only 2×. Some of the high-dose H2AX signal on plate 1 does not come from the antibody. The cause is not known yet.

## Open questions

- How long were cells exposed to etoposide before fixation?
- What explains the plate 1 no-antibody signal at high dose?
- Should the dose readout switch from foci count to intensity, or to pan-nuclear fraction, above 10 µM for H2AX?
