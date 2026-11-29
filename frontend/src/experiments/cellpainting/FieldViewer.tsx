/** Whole-field segmentation overlays at 0, 1, and 100 µM, side by side. */

import { useState } from 'react'
import { Toggle, plateOptions } from './controls'
import { ANTIBODY_DILUTIONS, ManifestStatus, assetUrl, conditionLabel, useManifest } from './manifest'

interface Props {
  set: string | undefined
  plate?: string
  dilution?: string
}

export default function FieldViewer({ set, plate: initialPlate = 'P3', dilution: initialDilution = '1:100' }: Props) {
  const { manifest, error } = useManifest(set)
  const [plate, setPlate] = useState(initialPlate)
  const [dilution, setDilution] = useState(initialDilution)

  if (!manifest || !set) return <ManifestStatus error={error} />

  const fields = manifest.fields
    .filter((f) => f.plate === plate && f.dilution === dilution)
    .sort((a, b) => manifest.conditions.indexOf(a.condition) - manifest.conditions.indexOf(b.condition))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Toggle label="Plate" options={plateOptions(manifest.plate_channels)} value={plate} onChange={setPlate} />
        <Toggle
          label="Dilution"
          options={ANTIBODY_DILUTIONS.map((value) => ({ value, label: value }))}
          value={dilution}
          onChange={setDilution}
        />
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        {fields.map((field) => (
          <figure key={field.image} className="space-y-1">
            <a href={assetUrl(set, field.image)} target="_blank" rel="noreferrer" title="Open full size">
              <img
                src={assetUrl(set, field.image)}
                alt={`${field.plate} ${field.well} field ${field.field}, ${conditionLabel(field.condition)}`}
                loading="lazy"
                className="block w-full rounded border"
              />
            </a>
            <figcaption className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{conditionLabel(field.condition)}</span> · {field.plate}{' '}
              {field.well}, field {field.field} · {field.nuclei} nuclei
            </figcaption>
          </figure>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        Hoechst in gray. Cyan is the nucleus mask, orange marks are H2AX foci, and magenta marks are 53BP1 foci; where the
        two overlap, magenta is drawn on top. Each field (640 µm across) is the site whose nucleus count is closest to the
        median for that well group. Click a field to open it full size.
      </p>
    </div>
  )
}
