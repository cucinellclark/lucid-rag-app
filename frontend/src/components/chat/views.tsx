/** Views for chat tool results.

Each chat tool returns a `view` reference ({ kind, ... }) next to its compact
result for the model. The components here fetch the full data from the existing
REST routes and draw it with the existing charts, so tables never go through the
chat stream. An unknown kind renders nothing. */

import { useEffect, useState } from 'react'
import { ArrowUpRight, ChevronRight, ExternalLink } from 'lucide-react'
import { Link } from 'react-router-dom'
import ExpressionChart from '@/components/ExpressionChart'
import MutationChart from '@/components/MutationChart'
import PathwayChart from '@/components/PathwayChart'
import { ScrnaGeneChart, ScrnaPathwayDoseChart } from '@/components/ScrnaCharts'
import { Spinner } from '@/components/ui/spinner'
import {
  fetchGeneAllStudies,
  fetchPathwayAllStudies,
  fetchRpe1Mutations,
  fetchScrnaGene,
  fetchScrnaPathway,
  type AllStudiesExpressionResponse,
  type AllStudiesPathwayResponse,
  type MutationsResponse,
  type ScrnaGeneResponse,
  type ScrnaPathwayResponse,
} from '@/lib/api'
import { TYPE_META, testsOf, useHypothesisGraph } from '@/lib/hypotheses'
import { experimentBySlug } from '@/experiments/registry'
import { cn } from '@/lib/utils'
import type {
  GeneViewRef,
  ExperimentViewRef,
  HypothesisViewRef,
  MutationsViewRef,
  PathwayViewRef,
  ScrnaGeneViewRef,
  ScrnaPathwayViewRef,
  SourcesViewRef,
  ViewRef,
} from '@/components/chat/viewRef'

export function ChatView({ view }: { view: { kind: string } }) {
  const v = view as ViewRef
  switch (v.kind) {
    case 'gene':
      return <GeneView view={v} />
    case 'pathway':
      return <PathwayView view={v} />
    case 'scrna_gene':
      return <ScrnaGeneView view={v} />
    case 'scrna_pathway':
      return <ScrnaPathwayView view={v} />
    case 'mutations':
      return <MutationsView view={v} />
    case 'experiment':
      return <ExperimentView view={v} />
    case 'hypothesis':
      return <HypothesisView view={v} />
    case 'sources':
      return <SourcesView view={v} />
    default:
      console.warn('chat: no view for kind', view.kind)
      return null
  }
}

/** An in-app link with query parameters, e.g. /expression?gene=CDKN1A. */
function hrefWith(path: string, params: Record<string, string>): string {
  return `${path}?${new URLSearchParams(params)}`
}

function Frame({
  title,
  subtitle,
  open,
  children,
}: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  /** "Open in …" link to the full explorer. */
  open?: { to: string; label: string }
  children: React.ReactNode
}) {
  return (
    <figure className="my-3 rounded-lg border bg-card p-3">
      <figcaption className="mb-2 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{title}</div>
          {subtitle && <div className="text-xs text-muted-foreground">{subtitle}</div>}
        </div>
        {open && (
          <Link to={open.to} className="inline-flex shrink-0 items-center gap-1 text-xs text-primary hover:underline">
            Open in {open.label} <ArrowUpRight className="h-3 w-3" />
          </Link>
        )}
      </figcaption>
      {children}
    </figure>
  )
}

function GeneView({ view }: { view: GeneViewRef }) {
  const [data, setData] = useState<AllStudiesExpressionResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    const ac = new AbortController()
    fetchGeneAllStudies(view.gene, ac.signal).then(setData, (e: Error) => e.name !== 'AbortError' && setError(e.message))
    return () => ac.abort()
  }, [view.gene])

  const results = data?.results.filter((r) => !view.datasets.length || view.datasets.includes(r.dataset_id)) ?? []
  const current = results.find((r) => r.dataset_id === selected) ?? results[0]

  return (
    <Frame
      title={`${view.gene} · bulk RNA-seq`}
      subtitle={results.length > 1 ? `${results.length} studies; pick one to chart` : undefined}
      // Open the explorer on the study shown here, not just the gene.
      open={{
        to: hrefWith('/expression', current ? { gene: view.gene, study: current.dataset_id } : { gene: view.gene }),
        label: 'Gene Explorer',
      }}
    >
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!error && !data && <Spinner />}
      <StudyPicker studies={results} current={current?.dataset_id} onPick={setSelected} />
      {current && (
        <ExpressionChart rows={current.rows} gene={current.gene} datasetId={current.dataset_id} xAxis={current.x_axis} grouping={current.grouping} />
      )}
    </Frame>
  )
}

const LIBRARY_LABELS: Record<string, string> = {
  MSigDB_Hallmark_2020: 'Hallmark',
  Reactome_2022: 'Reactome',
  GO_Biological_Process_2023: 'GO Biological Process',
}

function PathwayView({ view }: { view: PathwayViewRef }) {
  const [data, setData] = useState<AllStudiesPathwayResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    const ac = new AbortController()
    fetchPathwayAllStudies(view.library, view.term, ac.signal).then(setData, (e: Error) => e.name !== 'AbortError' && setError(e.message))
    return () => ac.abort()
  }, [view.library, view.term])

  const results = data?.results.filter((r) => !view.datasets.length || view.datasets.includes(r.dataset_id)) ?? []
  const current = results.find((r) => r.dataset_id === selected) ?? results[0]

  return (
    <Frame
      title={`${view.term} · ${LIBRARY_LABELS[view.library] ?? view.library}`}
      subtitle={results.length > 1 ? `Pathway NES; ${results.length} studies, pick one to chart` : 'Pathway NES'}
      open={{
        to: hrefWith(
          '/expression',
          current
            ? { pathway: view.term, library: view.library, study: current.dataset_id }
            : { pathway: view.term, library: view.library },
        ),
        label: 'Gene Explorer',
      }}
    >
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!error && !data && <Spinner />}
      <StudyPicker studies={results} current={current?.dataset_id} onPick={setSelected} />
      {current && data && <PathwayChart rows={current.rows} term={data.term} datasetId={current.dataset_id} />}
    </Frame>
  )
}

/** One button per study; the chart shows the picked one. */
function StudyPicker({
  studies,
  current,
  onPick,
}: {
  studies: { dataset_id: string; study_name: string }[]
  current: string | undefined
  onPick: (datasetId: string) => void
}) {
  if (studies.length < 2) return null
  return (
    <div className="mb-2 flex flex-wrap gap-1" role="tablist" aria-label="Study">
      {studies.map((r) => (
        <button
          key={r.dataset_id}
          type="button"
          role="tab"
          aria-selected={r.dataset_id === current}
          onClick={() => onPick(r.dataset_id)}
          className={cn(
            'rounded-full border px-2 py-0.5 text-xs',
            r.dataset_id === current ? 'border-foreground bg-foreground text-background' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {r.study_name}
        </button>
      ))}
    </div>
  )
}

/** Under every single-cell chart: what it compares, and that it is provisional (decision D). */
const SCRNA_SUBTITLE = 'Single cell, RPE1 Exp 4 week 9 · KO vs WT at each dose · provisional (rebuild check pending)'

/** Fetch once per key; abort on change. */
function useFetched<T>(key: string, load: (signal: AbortSignal) => Promise<T>): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null }>({ key, data: null, error: null })
  useEffect(() => {
    const ac = new AbortController()
    load(ac.signal).then(
      (data) => setState({ key, data, error: null }),
      (e: Error) => e.name !== 'AbortError' && setState({ key, data: null, error: e.message }),
    )
    return () => ac.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state.key === key ? state : { data: null, error: null }
}

function ScrnaGeneView({ view }: { view: ScrnaGeneViewRef }) {
  const { data, error } = useFetched<ScrnaGeneResponse>(view.gene, (signal) => fetchScrnaGene(view.gene, signal))
  return (
    <Frame
      title={`${view.gene} · single cell`}
      subtitle={SCRNA_SUBTITLE}
      open={{ to: hrefWith('/single-cell', { gene: view.gene }), label: 'Single Cell' }}
    >
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!error && !data && <Spinner />}
      {data && <ScrnaGeneChart gene={data.gene} rows={data.rows} />}
    </Frame>
  )
}

function ScrnaPathwayView({ view }: { view: ScrnaPathwayViewRef }) {
  const { data, error } = useFetched<ScrnaPathwayResponse>(`${view.collection}/${view.pathway}`, (signal) =>
    fetchScrnaPathway(view.collection, view.pathway, 'contrast', signal),
  )
  return (
    <Frame
      title={`${data?.label ?? view.pathway} · single cell`}
      subtitle={SCRNA_SUBTITLE}
      open={{ to: hrefWith('/single-cell', { pathway: view.pathway, collection: view.collection }), label: 'Single Cell' }}
    >
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!error && !data && <Spinner />}
      {data && <ScrnaPathwayDoseChart label={data.label} rows={data.rows} />}
    </Frame>
  )
}

function MutationsView({ view }: { view: MutationsViewRef }) {
  const { data, error } = useFetched<MutationsResponse>('rpe1', (signal) => fetchRpe1Mutations(signal))
  return (
    <Frame
      title={view.experiment ? `DNA mutations · RPE1 (asked about Experiment ${view.experiment})` : 'DNA mutations · RPE1'}
      subtitle="SNPs and indels absent from the unirradiated controls, per library. Hatched bars are mislabeled knockout libraries."
      open={{ to: '/mutations', label: 'DNA Mutations' }}
    >
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!error && !data && <Spinner />}
      {data && <MutationChart libraries={data.libraries} missing={data.missing} />}
    </Frame>
  )
}

const STATUS_CLASS: Record<string, string> = {
  stub: 'bg-muted text-muted-foreground',
  draft: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  published: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
}

function ExperimentView({ view }: { view: ExperimentViewRef }) {
  const e = experimentBySlug(view.slug)
  if (!e) return null
  const page = view.page ? e.pages?.find((p) => p.slug === view.page) : undefined
  const status = page?.status ?? e.status
  return (
    <Link
      to={page ? `/experiments/${e.slug}/${page.slug}` : `/experiments/${e.slug}`}
      className="my-3 block rounded-lg border bg-card p-3 hover:border-foreground/30"
    >
      <div className="mb-1 flex items-center gap-2 text-[11px] uppercase tracking-wide text-muted-foreground">
        Experiment
        <span className={cn('rounded px-1.5 py-0.5 normal-case tracking-normal', STATUS_CLASS[status])}>{status}</span>
      </div>
      <div className="text-sm font-medium">
        {e.title}
        {page && <span className="text-muted-foreground"> · {page.title}</span>}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{e.summary}</p>
    </Link>
  )
}

function HypothesisView({ view }: { view: HypothesisViewRef }) {
  const { graph, error } = useHypothesisGraph()
  const node = graph?.byId.get(view.id)

  if (error) return <p className="my-2 text-xs text-destructive">{error}</p>
  if (!graph) return <Spinner />
  if (!node) return null

  const { decisive } = testsOf(node)
  const meta = TYPE_META[node.type]
  return (
    <Link to={`/hypotheses/${node.id}`} className="my-3 block rounded-lg border bg-card p-3 hover:border-foreground/30">
      <div className="mb-1 flex items-center gap-2 text-[11px] uppercase tracking-wide text-muted-foreground">
        <span className="h-2 w-2 rounded-full" style={{ background: meta.color }} />
        {meta.name}
      </div>
      <div className="text-sm font-medium">{node.label}</div>
      {node.blurb && <p className="mt-1 text-xs text-muted-foreground">{node.blurb}</p>}
      {decisive && (
        <p className="mt-2 text-xs">
          <span className="font-medium">Decisive test: </span>
          {decisive}
        </p>
      )}
    </Link>
  )
}

/** The passages a literature search returned, numbered as the answer cites them.
Titles show; each passage opens on click. */
function SourcesView({ view }: { view: SourcesViewRef }) {
  if (!view.sources.length) return null
  return (
    <div className="my-3 rounded-lg border bg-card">
      <div className="border-b px-3 py-1.5 text-xs font-medium text-muted-foreground">
        {view.sources.length} passage{view.sources.length === 1 ? '' : 's'} from the literature
      </div>
      <ol className="divide-y">
        {view.sources.map((s) => {
          const m = s.metadata
          return (
            <li key={s.chunk_id} id={`source-${s.n}`}>
              <details className="group px-3 py-2">
                <summary className="flex cursor-pointer list-none items-start gap-2 text-sm">
                  <span className="mt-0.5 w-6 shrink-0 text-xs tabular-nums text-muted-foreground">[{s.n}]</span>
                  <span className="flex-1">
                    <span className="font-medium">{m.title || 'Untitled'}</span>
                    {m.year && <span className="text-muted-foreground"> · {m.year}</span>}
                  </span>
                  <ChevronRight className="mt-1 h-3 w-3 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
                </summary>
                <div className="mt-2 ml-8 space-y-2">
                  {m.authors && <p className="line-clamp-2 text-xs text-muted-foreground">{m.authors}</p>}
                  {m.doi_url && (
                    <a
                      href={m.doi_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      {m.doi || 'View source'} <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <p className="rounded-md border bg-muted/30 p-2 text-xs whitespace-pre-wrap">{s.content.trim()}</p>
                </div>
              </details>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
