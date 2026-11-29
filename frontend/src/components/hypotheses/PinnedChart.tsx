import { useEffect, useState } from 'react'
import ExpressionChart from '@/components/ExpressionChart'
import PathwayChart from '@/components/PathwayChart'
import { Spinner } from '@/components/ui/spinner'
import {
  fetchGeneAllStudies,
  fetchPathwayAllStudies,
  type AllStudiesExpressionResponse,
  type AllStudiesPathwayResponse,
} from '@/lib/api'
import type { ChartPin } from '@/lib/hypotheses'

/** A live chart pinned to a hypothesis in experiments/hypothesis-pins.json. */
export default function PinnedChart({ pin }: { pin: ChartPin }) {
  const [gene, setGene] = useState<AllStudiesExpressionResponse | null>(null)
  const [pathway, setPathway] = useState<AllStudiesPathwayResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const ac = new AbortController()
    setError(null)
    const fail = (e: Error) => e.name !== 'AbortError' && setError(e.message)
    if (pin.kind === 'gene' && pin.gene) fetchGeneAllStudies(pin.gene, ac.signal).then(setGene, fail)
    else if (pin.kind === 'pathway' && pin.term && pin.library)
      fetchPathwayAllStudies(pin.library, pin.term, ac.signal).then(setPathway, fail)
    else setError('Pin is missing its gene, or its pathway term and library')
    return () => ac.abort()
  }, [pin])

  const keep = (id: string) => !pin.datasets?.length || pin.datasets.includes(id)
  const title = pin.kind === 'gene' ? pin.gene : pin.term

  return (
    <figure className="rounded-lg border p-3">
      <figcaption className="mb-2">
        <div className="text-sm font-medium">{title}</div>
        {pin.note && <div className="text-xs text-muted-foreground">{pin.note}</div>}
      </figcaption>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!error && !gene && !pathway && <Spinner />}
      {gene?.results.filter((r) => keep(r.dataset_id)).map((r) => (
        <div key={r.dataset_id} className="mb-3">
          <div className="mb-1 text-xs text-muted-foreground">{r.study_name}</div>
          <ExpressionChart rows={r.rows} gene={r.gene} datasetId={r.dataset_id} xAxis={r.x_axis} grouping={r.grouping} />
        </div>
      ))}
      {pathway?.results.filter((r) => keep(r.dataset_id)).map((r) => (
        <div key={r.dataset_id} className="mb-3">
          <div className="mb-1 text-xs text-muted-foreground">{r.study_name}</div>
          <PathwayChart rows={r.rows} term={pathway.term} datasetId={r.dataset_id} />
        </div>
      ))}
    </figure>
  )
}
