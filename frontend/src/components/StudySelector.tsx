import { useEffect, useState } from 'react'
import { fetchExpressionStudies, type ExpressionStudy } from '@/lib/api'

interface Props {
  onSelect: (datasetId: string) => void
  selectedDataset: string
}

export default function StudySelector({ onSelect, selectedDataset }: Props) {
  const [studies, setStudies] = useState<ExpressionStudy[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    fetchExpressionStudies(controller.signal)
      .then((data) => {
        setStudies(data.studies)
        // Auto-select first dataset if nothing is selected
        if (!selectedDataset && data.studies.length > 0 && data.studies[0].datasets.length > 0) {
          onSelect(data.studies[0].datasets[0].dataset_id)
        }
        setLoading(false)
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setError(err.message)
          setLoading(false)
        }
      })
    return () => controller.abort()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div className="text-sm text-muted-foreground">Loading studies...</div>
  if (error) return <div className="text-sm text-red-500">Error: {error}</div>

  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className="text-sm font-medium text-foreground">Study:</label>
      <select
        value={selectedDataset}
        onChange={(e) => onSelect(e.target.value)}
        className="rounded-md border border-input bg-background px-3 py-2 text-sm
                   ring-offset-background focus:outline-none focus:ring-2
                   focus:ring-ring focus:ring-offset-2"
      >
        {studies.map((study) =>
          study.datasets.map((ds) => (
            <option key={ds.dataset_id} value={ds.dataset_id}>
              {study.name} — {study.cell_type}
            </option>
          )),
        )}
      </select>
    </div>
  )
}
