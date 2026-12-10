import { Fragment, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronRight, MessageSquare, Network } from 'lucide-react'
import HypothesisFocus from '@/components/hypotheses/HypothesisFocus'
import HypothesisSearch from '@/components/hypotheses/HypothesisSearch'
import PinnedChart from '@/components/hypotheses/PinnedChart'
import { Spinner } from '@/components/ui/spinner'
import {
  TYPE_META,
  aimOf,
  experimentsFor,
  groupsFor,
  linked,
  pinsFor,
  testsOf,
  useHypothesisGraph,
  type HNode,
  type HypothesisGraph,
} from '@/lib/hypotheses'

const CONFIDENCE_CLASS = {
  high: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  medium: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  low: 'bg-muted text-muted-foreground',
}

/** Structural parents, for the breadcrumb: Aim › proposal hypothesis › … */
function trail(g: HypothesisGraph, n: HNode): HNode[] {
  if (n.type === 'phyp') return [aimOf(g, n.id)].filter((x): x is HNode => !!x)
  if (n.type === 'ghyp') {
    const parent = linked(g, n.id, 'classifies', false)[0]
    return parent ? [...trail(g, parent), parent] : []
  }
  if (n.type === 'hyp') return linked(g, n.id, 'proposes', false).slice(0, 1)
  return []
}

function askLink(n: HNode): string {
  const q = n.blurb ? `${n.label}: ${n.blurb}` : n.label
  return `/chat?q=${encodeURIComponent(q)}`
}

export default function HypothesisDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { graph, error } = useHypothesisGraph()
  const listRefs = useRef<Record<string, HTMLDetailsElement | null>>({})
  const [openGroup, setOpenGroup] = useState<string | null>(null)

  useEffect(() => setOpenGroup(null), [id])

  if (error) return <main className="mx-auto max-w-[88rem] px-4 py-6 text-sm text-destructive">{error}</main>
  if (!graph)
    return (
      <main className="flex justify-center py-24">
        <Spinner />
      </main>
    )

  const node = graph.byId.get(id)
  if (!node)
    return (
      <main className="mx-auto max-w-[88rem] px-4 py-6">
        <p className="text-sm">
          No hypothesis with id <code>{id}</code>.{' '}
          <Link to="/hypotheses" className="underline">
            Back to the map
          </Link>
        </p>
      </main>
    )

  const groups = groupsFor(graph, id)
  const { decisive, pruned, rest } = testsOf(node)
  const experiments = experimentsFor(id)
  const pins = pinsFor(id)
  const crumbs = trail(graph, node)

  const showGroup = (key: string) => {
    setOpenGroup(key)
    requestAnimationFrame(() => listRefs.current[key]?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  return (
    <main className="mx-auto max-w-[88rem] px-4 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground" aria-label="Breadcrumb">
          <Link to="/hypotheses" className="hover:text-foreground">
            Hypotheses
          </Link>
          {crumbs.map((c) => (
            <Fragment key={c.id}>
              <ChevronRight className="h-3.5 w-3.5" />
              <Link to={`/hypotheses/${c.id}`} className="hover:text-foreground">
                {c.label.split(' · ')[0]}
              </Link>
            </Fragment>
          ))}
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="text-foreground">{node.label.split(' · ')[0].slice(0, 48)}</span>
        </nav>
        <HypothesisSearch graph={graph} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="rounded-xl border bg-card p-2 lg:sticky lg:top-16 lg:self-start">
          <HypothesisFocus graph={graph} focusId={id} onSelect={(nid) => navigate(`/hypotheses/${nid}`)} onMore={showGroup} />
        </div>

        <article className="space-y-6">
          <header>
            <div className="mb-1 flex items-center gap-2 text-xs uppercase tracking-wide text-muted-foreground">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: TYPE_META[node.type].color }} />
              {TYPE_META[node.type].name}
              {node.layer && ` · ${node.layer} layer`}
            </div>
            <h1 className="text-xl font-semibold leading-snug">{node.label}</h1>
            {node.blurb && <p className="mt-2 text-sm">{node.blurb}</p>}
            {node.type === 'ghyp' && node.rationale && (
              <p className="mt-2 text-sm">
                <span className={`mr-2 rounded px-1.5 py-0.5 text-[11px] ${CONFIDENCE_CLASS[node.confidence ?? 'low']}`}>
                  {node.confidence ?? 'unknown'} confidence
                </span>
                {node.rationale}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to={askLink(node)} state={{ autoSend: true }} className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90">
                <MessageSquare className="h-4 w-4" /> Ask about this
              </Link>
              <a href={`/graph#${encodeURIComponent(id)}`} className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm hover:bg-muted">
                <Network className="h-4 w-4" /> Show in full graph
              </a>
            </div>
          </header>

          {(decisive || pruned) && (
            <section className="grid gap-3 sm:grid-cols-2">
              {decisive && (
                <div className="rounded-lg border p-3">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Decisive test</h2>
                  <p className="mt-1 text-sm">{decisive}</p>
                </div>
              )}
              {pruned && (
                <div className="rounded-lg border p-3">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pruned if</h2>
                  <p className="mt-1 text-sm">{pruned}</p>
                </div>
              )}
            </section>
          )}

          {rest.length > 0 && (
            <section className="space-y-2 text-sm text-muted-foreground">
              {rest.map((d, i) => (
                <p key={i}>{d}</p>
              ))}
            </section>
          )}

          <section aria-label="Evidence">
            <h2 className="mb-2 text-sm font-semibold">Evidence</h2>
            {experiments.length === 0 && pins.length === 0 ? (
              <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
                No experiments or charts are linked to this yet. Links are curated by hand in the experiment registry and{' '}
                <code className="text-xs">hypothesis-pins.json</code>; the site does not infer support.
              </p>
            ) : (
              <div className="space-y-3">
                {experiments.map((e) => (
                  <Link key={e.slug} to={`/experiments/${e.slug}`} className="block rounded-lg border p-3 hover:border-foreground/30">
                    <div className="text-sm font-medium">{e.title}</div>
                    <div className="text-xs text-muted-foreground">{e.summary}</div>
                  </Link>
                ))}
                {pins.map((p, i) => (
                  <PinnedChart key={i} pin={p} />
                ))}
              </div>
            )}
          </section>

          {groups.map((gr) => (
            <details
              key={gr.key}
              ref={(el) => {
                listRefs.current[gr.key] = el
              }}
              open={openGroup === gr.key || gr.nodes.length <= 8}
              className="group rounded-lg border"
            >
              <summary className="cursor-pointer select-none px-3 py-2 text-sm font-semibold">
                {gr.label} <span className="font-normal text-muted-foreground">· {gr.nodes.length}</span>
              </summary>
              <ul className="divide-y border-t">
                {gr.nodes.map((n) => (
                  <li key={n.id}>
                    <Link to={`/hypotheses/${n.id}`} className="block px-3 py-2 hover:bg-muted/50">
                      <div className="flex items-start gap-2 text-sm">
                        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: TYPE_META[n.type].color }} />
                        <span>{n.label}</span>
                        {n.confidence && (
                          <span className={`ml-auto shrink-0 rounded px-1.5 py-0.5 text-[10px] ${CONFIDENCE_CLASS[n.confidence]}`}>
                            {n.confidence}
                          </span>
                        )}
                      </div>
                      {(n.rationale || n.blurb) && (
                        <p className="ml-4 mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.rationale || n.blurb}</p>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </article>
      </div>
    </main>
  )
}
