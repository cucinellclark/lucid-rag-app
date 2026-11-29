/** Live components a post can embed with a leaf directive.

In a post, `::dose-rates` on its own line renders the dose-rate table for the
post's doses. Directive attributes are passed through as strings, so
`::dose-rates{dataset=rpe1_exp3}` overrides the dataset used for labels.
Add a new slot by adding an entry to SLOTS.

Cell Painting slots read the post's image set (`cellPaintingSet` in the
registry, or `set=` on the directive) from frontend/public/cellpainting/:
`::cellpainting-dose{plate=P3 metric=foci}`,
`::cellpainting-fields{plate=P3 dilution=1:100}`,
`::cellpainting-nuclei{plate=P3 dilution=1:100 channel=both}`.
*/

import type { ReactNode } from 'react'
import DoseRateTable from '@/components/DoseRateTable'
import DoseChart from './cellpainting/DoseChart'
import FieldViewer from './cellpainting/FieldViewer'
import NucleusGallery from './cellpainting/NucleusGallery'
import type { Experiment } from './registry'

export interface SlotProps {
  experiment: Experiment
  attrs: Record<string, string>
}

const SLOTS: Record<string, (props: SlotProps) => ReactNode> = {
  'dose-rates': ({ experiment, attrs }) => (
    <DoseRateTable
      datasetId={attrs.dataset ?? experiment.datasetIds[0] ?? ''}
      rows={experiment.doses.map((dose) => ({ dose }))}
    />
  ),
  'cellpainting-dose': ({ experiment, attrs }) => (
    <DoseChart set={attrs.set ?? experiment.cellPaintingSet} plate={attrs.plate} metric={attrs.metric} />
  ),
  'cellpainting-fields': ({ experiment, attrs }) => (
    <FieldViewer set={attrs.set ?? experiment.cellPaintingSet} plate={attrs.plate} dilution={attrs.dilution} />
  ),
  'cellpainting-nuclei': ({ experiment, attrs }) => (
    <NucleusGallery
      set={attrs.set ?? experiment.cellPaintingSet}
      plate={attrs.plate}
      dilution={attrs.dilution}
      channel={attrs.channel}
    />
  ),
}

export function Slot({ name, ...props }: SlotProps & { name: string }) {
  const render = SLOTS[name]
  if (!render) {
    return (
      <div className="not-prose my-4 rounded-md border border-dashed p-3 text-sm text-muted-foreground">
        Unknown slot <code>::{name}</code>
      </div>
    )
  }
  return <div className="not-prose my-4">{render(props)}</div>
}
