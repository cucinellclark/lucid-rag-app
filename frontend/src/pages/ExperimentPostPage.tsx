import { Link, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import PostBody from '@/experiments/PostBody'
import { experimentBySlug, postBody } from '@/experiments/registry'

export default function ExperimentPostPage() {
  const { slug = '', page: pageSlug } = useParams()
  const experiment = experimentBySlug(slug)
  const page = pageSlug ? experiment?.pages?.find((p) => p.slug === pageSlug) : undefined
  const pageMissing = pageSlug != null && page == null
  const markdown = experiment && !pageMissing ? postBody(experiment.slug, page?.slug) : null
  const status = page ? page.status : experiment?.status

  return (
    <div className="min-h-screen bg-background">
      <div className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="max-w-[88rem] mx-auto px-4 py-3 flex items-center gap-4">
          <Link
            to="/experiments"
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Experiments
          </Link>
          <h1 className="text-xl font-semibold">{experiment?.title ?? 'Not found'}</h1>
          {status === 'stub' && <Badge variant="secondary">Coming soon</Badge>}
          {status === 'draft' && <Badge variant="secondary">Draft</Badge>}
        </div>
        {experiment?.pages && experiment.pages.length > 0 && (
          <nav className="max-w-[88rem] mx-auto px-4 flex gap-1" aria-label="Experiment pages">
            {[{ slug: '', title: 'Overview' }, ...experiment.pages].map((tab) => {
              const active = (tab.slug || undefined) === pageSlug
              return (
                <Link
                  key={tab.slug || 'overview'}
                  to={tab.slug ? `/experiments/${experiment.slug}/${tab.slug}` : `/experiments/${experiment.slug}`}
                  aria-current={active ? 'page' : undefined}
                  className={active
                    ? 'border-b-2 border-primary px-3 py-2 text-sm font-medium text-foreground'
                    : 'border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground'}
                >
                  {tab.title}
                </Link>
              )
            })}
          </nav>
        )}
      </div>

      {!experiment || pageMissing ? (
        <div className="max-w-[88rem] mx-auto px-4 py-6">
          <p className="text-sm text-muted-foreground">
            {experiment
              ? <>No page named <code>{pageSlug}</code> in {experiment.title}.{' '}</>
              : <>No experiment named <code>{slug}</code>.{' '}</>}
            <Link to="/experiments" className="underline">Back to the list</Link>.
          </p>
        </div>
      ) : (
        <div className="max-w-[88rem] mx-auto px-4 py-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0">
            {markdown ? (
              <PostBody experiment={experiment} markdown={markdown} />
            ) : (
              <p className="text-sm text-muted-foreground">{experiment.summary} The write-up is not started.</p>
            )}
          </div>

          <aside className="space-y-4 text-sm lg:sticky lg:top-6 lg:self-start">
            <dl className="space-y-3 rounded-lg border p-4">
              <Fact label="Cell line" value={experiment.cellLine} />
              <Fact label="Design" value={experiment.design} />
              <Fact label="Doses" value={experiment.doses.join(', ')} mono />
              <Fact label="Timepoints" value={experiment.timepoints} />
              <Fact label="Assays" value={experiment.assays.join(', ')} />
            </dl>

            {experiment.tools.length > 0 && (
              <div className="rounded-lg border p-4 space-y-2">
                <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Explore the data</h2>
                <ul className="space-y-1">
                  {experiment.tools.map((tool) => (
                    <li key={tool.to}>
                      <Link to={tool.to} className="text-primary hover:underline">
                        {tool.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-lg border p-4 space-y-2">
              <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Source folders</h2>
              <ul className="space-y-1 break-all font-mono text-xs text-muted-foreground">
                {experiment.sources.map((source) => (
                  <li key={source}>{source}</li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}

function Fact({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className={mono ? 'font-mono' : undefined}>{value}</dd>
    </div>
  )
}
