import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EXPERIMENTS } from '@/experiments/registry'
import { fetchCellPaintingSummary, type CellPaintingSummary } from '@/lib/api'

export default function CellPaintingPage() {
  const [summary, setSummary] = useState<CellPaintingSummary | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetchCellPaintingSummary(controller.signal)
      .then(setSummary)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setError(err instanceof Error ? err.message : 'An error occurred')
      })
    return () => controller.abort()
  }, [])

  const labeled = summary ? summary.total - summary.unlabeled : 0
  const writeUps = EXPERIMENTS.filter((e) => e.group === 'cellpainting')

  return (
    <div className="min-h-screen bg-background">
      <div className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="max-w-[88rem] mx-auto px-4 py-3 flex items-center gap-4">
          <Link
            to="/"
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Home
          </Link>
          <h1 className="text-xl font-semibold">Cell Painting</h1>
        </div>
      </div>

      <div className="max-w-[88rem] mx-auto px-4 py-6 space-y-6">
        <p className="max-w-3xl text-sm text-muted-foreground">
          Cell Painting experiments and the tools built on them. Each experiment has a write-up with
          sample images; the tools work on the September 2026 RPE-1 dose plates.
        </p>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30 p-4">
            <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
          </div>
        )}

        {writeUps.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Experiments</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {writeUps.map((experiment) => (
                <Link key={experiment.slug} to={`/experiments/${experiment.slug}`} className="group block">
                  <Card className="h-full transition-all hover:shadow-lg hover:border-primary/50 cursor-pointer">
                    <CardHeader>
                      <CardTitle className="flex items-start justify-between gap-2">
                        <span>{experiment.title}</span>
                        {experiment.status !== 'published' && (
                          <Badge variant="secondary" className="shrink-0">
                            {experiment.status === 'draft' ? 'Draft' : 'Coming soon'}
                          </Badge>
                        )}
                      </CardTitle>
                      <CardDescription>{experiment.summary}</CardDescription>
                    </CardHeader>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        )}

        <h2 className="text-lg font-semibold">Tools</h2>
        {summary && (
          <p className="text-sm text-muted-foreground">
            {labeled.toLocaleString()} / {summary.total.toLocaleString()} labeled
            {' · '}
            {summary.by_label['pan-nuclear'].toLocaleString()} pan-nuclear
            {' · '}
            {summary.by_label.punctate.toLocaleString()} punctate
            {' · '}
            {summary.by_label.unsure.toLocaleString()} unsure
          </p>
        )}
        <Link to="/cellpainting/53bp1" className="group block max-w-xl">
          <Card className="h-full transition-all hover:shadow-lg hover:border-primary/50 cursor-pointer">
            <CardHeader>
              <CardTitle>53BP1 Classification</CardTitle>
              <CardDescription>
                Call each H2AX nucleus pan-nuclear or punctate, with the matching 53BP1 image shown
                beside it.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
      </div>
    </div>
  )
}
