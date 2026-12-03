/**
 * Hand corrections layered over the plate labels in `_lucid_index/catalog.json`.
 *
 * The catalog parses labels from folder names on Polaris (`label.source: "parsed"`).
 * Add an entry here, keyed by the plate's full collection path, wherever the
 * parsed label is wrong, missing or ambiguous. Every field is optional and
 * replaces the parsed value.
 *
 * No well-to-dose map exists yet: the Harmony Assaylayout files are empty.
 * When the lab provides one, it goes here, per plate series.
 */

export interface PlateLabelOverride {
  /** Card and page title. */
  text?: string
  /** Gallery section the plate is listed under. */
  group?: string
  /** One line shown under the title. */
  note?: string
  /** A later export replaces this one: listed last, dimmed. */
  superseded?: boolean
  /** ISO date, when the plate metadata has none. */
  measured_at?: string
}

const HUVEC_W1_ORIGINAL = 'HUVEC_Experiment1/cell_painting/extracted/20240718_Week1'
const EXP3_2026 =
  'RPE1_Experiment3/cell_painting/extracted/20260401_20x_ORNL_CellPainting_RPE-1_Plate1to4-Measurement'

export const PLATE_LABEL_OVERRIDES: Record<string, PlateLabelOverride> = {
  // An RPE-1 plate stored in the Fibroblast Week 1–2 export; its name carries no week or plate code.
  'Fibroblast_Experiment2/cell_painting/extracted/20241003_NewWeek1_Week2/20241002_OSU_HTSC_MW_ANL_CellPainting_RPE-1_5__2024-10-03T10_42_33-Measurement 1':
    {
      text: 'RPE-1 plate 5',
      group: 'Other plates',
      note: 'Stored with the Fibroblast Week 1–2 export; week and plate role not recorded in its name.',
    },

  // HUVEC Week 1 was exported twice. The "_Corrected" export is the one to use:
  // its P3 is identical, and its P8 has all 20 wells (the original has 4).
  [`${HUVEC_W1_ORIGINAL}/20240717_OSU_HTSC_MW_ANL_CellPainting_P3_8stacks_1__2024-07-17T17_38_31-Measurement 1`]: {
    text: 'Week 1 · Plate P3 · original export',
    note: 'Same measurement as P3 in the corrected Week 1 export.',
    superseded: true,
  },
  [`${HUVEC_W1_ORIGINAL}/20240717_OSU_HTSC_MW_ANL_CellPainting_P8_8Stacks_1__2024-07-17T18_17_02-Measurement 1`]: {
    text: 'Week 1 · Plate P8 · original export',
    note: 'Only 4 wells; the corrected Week 1 export has all 20.',
    superseded: true,
  },

  // The HUVEC control plate from the older Harmony export has no plate metadata.
  'HUVEC_Experiment1/cell_painting/extracted/20240701_ContolPlate_Cell_Painting/20240701_ContolPlate_Cell Painting/hs/61d4d1c2-cfc2-4b32-a1c9-5a65c962087e':
    {
      text: 'Control plate · 2024-07-01',
      group: 'Control plate (2024-07-01)',
      note: 'Older Harmony export; no week recorded.',
      measured_at: '2024-07-01',
    },

  // Experiment 3's 2026 imaging run (20x), separate from the 2025 trials 1–6.
  [`${EXP3_2026}/20260331_20x_ORNL_CellPainting_RPE-1_Plate1__2026-03-31T16_05_04-Measurement 1`]: {
    text: '2026 run · Plate P1',
    group: '2026 run (20x)',
  },
  [`${EXP3_2026}/20260331_20x_ORNL_CellPainting_RPE-1_Plate4__2026-04-01T13_43_05-Measurement 1`]: {
    text: '2026 run · Plate P4',
    group: '2026 run (20x)',
  },
  [`${EXP3_2026}/20260401_20x_ORNL_CellPainting_RPE-1_Plate2__2026-04-01T16_06_14-Measurement 1`]: {
    text: '2026 run · Plate P2',
    group: '2026 run (20x)',
  },
  [`${EXP3_2026}/20260401_20x_ORNL_CellPainting_RPE-1_Plate3__2026-04-01T17_38_54-Measurement 1`]: {
    text: '2026 run · Plate P3',
    group: '2026 run (20x)',
  },
}
