import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EXPERIMENTS, GROUP_LABELS, GROUP_ORDER, type ExperimentStatus } from '@/experiments/registry'

const STATUS_LABELS: Record<ExperimentStatus, string> = {
  stub: 'Coming soon',
  draft: 'Draft',
  published: '',
}

export default function ExperimentsPage() {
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
          <h1 className="text-xl font-semibold">Experiments</h1>
        </div>
      </div>

      <div className="max-w-[88rem] mx-auto px-4 py-6 space-y-8">
        <p className="max-w-3xl text-sm text-muted-foreground">
          Write-ups of each LUCID experiment and of the analyses that join them. Gene Explorer, Single
          Cell, and DNA Mutations stay the place to look up any gene or sample across all of them.
        </p>

        {GROUP_ORDER.map((group) => (
          <section key={group} className="space-y-3">
            <h2 className="text-lg font-semibold">{GROUP_LABELS[group]}</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {EXPERIMENTS.filter((e) => e.group === group).map((experiment) => (
                <Link key={experiment.slug} to={`/experiments/${experiment.slug}`} className="group block">
                  <Card className="h-full transition-all hover:shadow-lg hover:border-primary/50 cursor-pointer">
                    <CardHeader>
                      <CardTitle className="flex items-start justify-between gap-2">
                        <span>{experiment.title}</span>
                        {STATUS_LABELS[experiment.status] && (
                          <Badge variant="secondary" className="shrink-0">
                            {STATUS_LABELS[experiment.status]}
                          </Badge>
                        )}
                      </CardTitle>
                      <CardDescription>{experiment.summary}</CardDescription>
                      <p className="pt-1 text-xs text-muted-foreground">
                        {experiment.assays.join(' · ')} · {experiment.timepoints}
                      </p>
                    </CardHeader>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
