import { compareDoses, doseColor, doseRateFor } from '@/lib/doseRates'

interface DoseSource {
  dose: string | null
}

interface Props {
  datasetId: string
  rows: DoseSource[]
}

export default function DoseRateTable({ datasetId, rows }: Props) {
  const doses = Array.from(new Set(rows.map((r) => r.dose).filter((d): d is string => Boolean(d))))
    .sort(compareDoses)
  if (doses.length === 0) return null

  const rates = doses.map((dose) => doseRateFor(datasetId, dose))
  const showCampaign = rates.some((r) => r.campaignCode)
  const showControlNote = rates.some((r) => r.code === 'd0')

  return (
    <div className="mb-4 space-y-2">
      <h3 className="text-sm font-medium">Dose rates (mGy/h)</h3>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-3 py-2 text-left font-medium text-muted-foreground">Code</th>
              {showCampaign && (
                <th className="px-3 py-2 text-left font-medium text-muted-foreground">Dose code</th>
              )}
              <th className="px-3 py-2 text-left font-medium text-muted-foreground">Predicted (mGy/h)</th>
              <th className="px-3 py-2 text-left font-medium text-muted-foreground">Measured (mGy/h)</th>
            </tr>
          </thead>
          <tbody>
            {rates.map((rate, index) => (
              <tr key={rate.code} className="border-b last:border-0">
                <td className="px-3 py-1.5 font-mono">
                  <span className="inline-flex items-center gap-2">
                    <span
                      className="inline-block h-3 w-3 rounded-sm"
                      style={{ backgroundColor: doseColor(datasetId, rate.code, index) }}
                    />
                    {rate.code}
                  </span>
                </td>
                {showCampaign && (
                  <td className="px-3 py-1.5 font-mono">{rate.campaignCode ?? '—'}</td>
                )}
                <td className="px-3 py-1.5 tabular-nums">{rate.predictedMgyPerH}</td>
                <td className="px-3 py-1.5 tabular-nums">{rate.measuredMgyPerH}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Predicted and measured rates are mGy/h from the recovery dosimetry table.
        Each experiment lists only the doses in that experiment. The measured rate is shared by every study that uses the same dose code.
        {showCampaign && ' Experiment 3 numeric labels are mapped onto the dA–dE series.'}
        {showControlNote && ' d0 is the unirradiated control and has no measured rate.'}
      </p>
    </div>
  )
}
