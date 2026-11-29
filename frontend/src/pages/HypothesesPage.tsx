import { Link } from 'react-router-dom'
import { Network } from 'lucide-react'
import HypothesisMap, { MapLegend } from '@/components/hypotheses/HypothesisMap'
import HypothesisSearch from '@/components/hypotheses/HypothesisSearch'
import { Spinner } from '@/components/ui/spinner'
import {
  TYPE_META,
  evidenceCount,
  linked,
  ofType,
  splitLabel,
  useHypothesisGraph,
} from '@/lib/hypotheses'

export default function HypothesesPage() {
  const { graph, error } = useHypothesisGraph()

  return (
    <main className="mx-auto max-w-[88rem] px-4 py-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Hypotheses</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Each LUCID Aim tests a set of rival proposal hypotheses. Hover to see what connects, and click any node to
            explore its neighbourhood.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {graph && <HypothesisSearch graph={graph} />}
          <a
            href="/graph"
            className="flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <Network className="h-4 w-4" /> Full graph
          </a>
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {!graph && !error && (
        <div className="flex justify-center py-24">
          <Spinner />
        </div>
      )}

      {graph && (
        <>
          <div className="rounded-xl border bg-card p-2">
            <HypothesisMap graph={graph} />
          </div>
          <MapLegend className="mt-3 px-1" />

          {/* The same content as a list, for scanning and for screen readers. */}
          <section className="mt-10 grid gap-8 lg:grid-cols-3" aria-label="Hypotheses by aim">
            {ofType(graph, 'aim').map((aim) => (
              <div key={aim.id}>
                <Link to={`/hypotheses/${aim.id}`} className="group block">
                  <h2 className="text-base font-semibold group-hover:underline" style={{ color: TYPE_META.aim.color }}>
                    {aim.label}
                  </h2>
                </Link>
                <ul className="mt-3 space-y-3">
                  {linked(graph, aim.id, 'has_hypothesis', true).map((h) => {
                    const [code, name] = splitLabel(h.label)
                    const granular = linked(graph, h.id, 'classifies', true).length
                    const evidence = evidenceCount(h.id)
                    return (
                      <li key={h.id}>
                        <Link to={`/hypotheses/${h.id}`} className="group block rounded-lg border p-3 hover:border-foreground/30">
                          <div className="flex items-baseline gap-2">
                            <span className="text-sm font-semibold" style={{ color: TYPE_META.phyp.color }}>
                              {code}
                            </span>
                            <span className="text-sm font-medium group-hover:underline">{name}</span>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">{h.blurb}</p>
                          <p className="mt-2 text-[11px] text-muted-foreground">
                            {granular} granular · {evidence} linked evidence
                          </p>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </section>

          <section className="mt-10" aria-label="Open problems">
            <h2 className="text-base font-semibold" style={{ color: TYPE_META.orq.color }}>
              Open problems
            </h2>
            <ul className="mt-3 grid gap-2 md:grid-cols-2">
              {ofType(graph, 'orq').map((p) => (
                <li key={p.id}>
                  <Link to={`/hypotheses/${p.id}`} className="text-sm hover:underline">
                    {p.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  )
}
