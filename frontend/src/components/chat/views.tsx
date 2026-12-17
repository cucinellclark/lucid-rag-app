/** Views for chat tool results.

Each chat tool returns a `view` reference ({ kind, ... }) next to its compact
result for the model. The components here fetch the full data from the existing
REST routes and draw it with the existing charts, so tables never go through the
chat stream. An unknown kind renders nothing. */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  ImageDown,
  Maximize2,
  MessageSquare,
  Minimize2,
  Table2,
  X,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import ExpressionChart from '@/components/ExpressionChart'
import ExpressionTable from '@/components/ExpressionTable'
import MutationChart from '@/components/MutationChart'
import MutationTable from '@/components/MutationTable'
import PathwayChart from '@/components/PathwayChart'
import PathwayTable from '@/components/PathwayTable'
import { ScrnaGeneChart, ScrnaPathwayDoseChart } from '@/components/ScrnaCharts'
import ScrnaGeneTable from '@/components/ScrnaGeneTable'
import ScrnaPathwayTable from '@/components/ScrnaPathwayTable'
import { useChatAsk, useReportChart } from '@/components/chat/chartContext'
import { FilesView } from '@/components/chat/FilesView'
import { StudyChips, StudyHeatmaps, ViewSwitch, useChartView, type StudySummary } from '@/components/chat/StudyViews'
import { downloadCsv, downloadPng, fileStem } from '@/lib/chartExport'
import { sameMark, type ChartMark } from '@/lib/chartMarks'
import { doseRateLabel } from '@/lib/doseRates'
import { scrnaDoseTick, scrnaPhaseLabel } from '@/lib/scrna'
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
  ChartFocus,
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
    case 'files':
      return <FilesView view={v} />
    default:
      console.warn('chat: no view for kind', view.kind)
      return null
  }
}

/** An in-app link with query parameters, e.g. /expression?gene=CDKN1A. */
function hrefWith(path: string, params: Record<string, string>): string {
  return `${path}?${new URLSearchParams(params)}`
}

/** Number formatting for captions and questions. */
function fmt(value: number | null | undefined, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return 'n/a'
  return value.toFixed(digits)
}

function fmtP(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'n/a'
  return value < 0.001 ? value.toExponential(1) : value.toFixed(3)
}

/** The selected bar under a chart: what it is, and a button that asks about
 * it in the open conversation (docs/CHART_INTERACTION_PLAN.md, A and B). */
function MarkCaption({
  label,
  question,
  fromAnswer,
  focusLabel = 'Largest significant change:',
  onClear,
}: {
  label: string
  question: string
  /** The mark is the tool's focus, not one the reader clicked. */
  fromAnswer: boolean
  /** How the tool chose its focus. */
  focusLabel?: string
  onClear: () => void
}) {
  const ask = useChatAsk()
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs">
      <span className="text-muted-foreground">{fromAnswer ? focusLabel : 'Selected:'}</span>
      <span className="font-medium">{label}</span>
      <span className="ml-auto flex items-center gap-1.5">
        {ask && (
          <button
            type="button"
            onClick={() => ask(question)}
            title={question}
            className="inline-flex items-center gap-1 rounded border bg-background px-2 py-0.5 hover:bg-muted"
          >
            <MessageSquare className="h-3 w-3" /> Ask about this
          </button>
        )}
        <button type="button" onClick={onClear} aria-label="Clear selection" className="rounded p-0.5 text-muted-foreground hover:text-foreground">
          <X className="h-3.5 w-3.5" />
        </button>
      </span>
    </div>
  )
}

const HINT = 'Click a bar to select it and ask about it.'

function IconButton({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cn('rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground', active && 'bg-muted text-foreground')}
    >
      {children}
    </button>
  )
}

function Frame({
  title,
  subtitle,
  open,
  csv,
  table,
  caption,
  children,
}: {
  title: string
  subtitle?: React.ReactNode
  /** "Open in …" link to the full explorer. */
  open?: { to: string; label: string }
  /** Rows to download as CSV. */
  csv?: () => Record<string, unknown>[]
  /** The data as a table, shown on request. */
  table?: ReactNode
  /** Under the chart: the selected bar, or a hint. */
  caption?: ReactNode
  children: React.ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  const [showTable, setShowTable] = useState(false)
  const chartRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!expanded) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setExpanded(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expanded])

  const figure = (
    <figure className={cn('rounded-lg border bg-card p-3', expanded ? 'mx-auto max-w-6xl shadow-xl' : 'my-3')}>
      <figcaption className="mb-2 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{title}</div>
          {subtitle && <div className="text-xs text-muted-foreground">{subtitle}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {table && (
            <IconButton label={showTable ? 'Hide data table' : 'Show data table'} onClick={() => setShowTable((v) => !v)} active={showTable}>
              <Table2 className="h-3.5 w-3.5" />
            </IconButton>
          )}
          <IconButton label="Download PNG" onClick={() => chartRef.current && void downloadPng(chartRef.current, `${fileStem(title)}.png`)}>
            <ImageDown className="h-3.5 w-3.5" />
          </IconButton>
          {csv && (
            <IconButton label="Download CSV" onClick={() => downloadCsv(csv(), `${fileStem(title)}.csv`)}>
              <FileSpreadsheet className="h-3.5 w-3.5" />
            </IconButton>
          )}
          <IconButton label={expanded ? 'Close (Esc)' : 'Expand'} onClick={() => setExpanded((v) => !v)}>
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </IconButton>
          {open && (
            <Link to={open.to} className="ml-1 inline-flex items-center gap-1 text-xs text-primary hover:underline">
              Open in {open.label} <ArrowUpRight className="h-3 w-3" />
            </Link>
          )}
        </div>
      </figcaption>
      <div ref={chartRef}>{children}</div>
      {caption}
      {showTable && table && <div className="mt-3 max-h-96 overflow-auto rounded border">{table}</div>}
    </figure>
  )

  if (!expanded) return figure
  return (
    <>
      {/* Keep the chat's layout steady while the chart is shown full size. */}
      <div className="my-3 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">{title} is expanded.</div>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="fixed inset-0 z-50 overflow-auto bg-background/85 p-6 backdrop-blur-sm"
        onClick={(e) => e.target === e.currentTarget && setExpanded(false)}
      >
        {figure}
      </div>
    </>
  )
}

/** The reader's selected bar, starting on the tool's focus. Clicking the
 * selected bar again clears it. */
function useMark(initial: ChartMark | null): {
  mark: ChartMark | null
  fromAnswer: boolean
  select: (m: ChartMark) => void
  /** Select without the click-again-to-clear toggle (heatmap cells). */
  set: (m: ChartMark) => void
  clear: () => void
} {
  const [state, setState] = useState<{ mark: ChartMark | null; fromAnswer: boolean }>({ mark: initial, fromAnswer: initial != null })
  return {
    mark: state.mark,
    fromAnswer: state.fromAnswer,
    select: (m) => setState((s) => (sameMark(s.mark, m) ? { mark: null, fromAnswer: false } : { mark: m, fromAnswer: false })),
    set: (m) => setState({ mark: m, fromAnswer: false }),
    clear: () => setState({ mark: null, fromAnswer: false }),
  }
}

function focusMark(focus: ChartFocus | null | undefined): ChartMark | null {
  if (!focus) return null
  return { dose: focus.dose ?? null, week: focus.week ?? null, phase: focus.phase ?? null }
}

function GeneView({ view }: { view: GeneViewRef }) {
  const [data, setData] = useState<AllStudiesExpressionResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Open on the study the answer is about (the tool's focus), else the first.
  const [selected, setSelected] = useState<string | null>(view.focus?.dataset_id ?? null)
  const marks = useMark(focusMark(view.focus))
  const [mode, setMode] = useChartView()

  useEffect(() => {
    const ac = new AbortController()
    fetchGeneAllStudies(view.gene, ac.signal).then(setData, (e: Error) => e.name !== 'AbortError' && setError(e.message))
    return () => ac.abort()
  }, [view.gene])

  const results = data?.results.filter((r) => !view.datasets.length || view.datasets.includes(r.dataset_id)) ?? []
  const current = results.find((r) => r.dataset_id === selected) ?? results[0]
  // The answer's mark belongs to its own study only.
  const mark = marks.fromAnswer && current?.dataset_id !== view.focus?.dataset_id ? null : marks.mark
  const row = current && mark ? current.rows.find((r) => (r.dose ?? null) === mark.dose && r.week === mark.week) : undefined

  useReportChart(current ? { kind: 'gene', gene: view.gene, dataset_id: current.dataset_id, mark: row ? mark : null } : null)

  const where = row ? `${row.dose ? `${row.dose}, ` : ''}${current?.x_axis === 'week' ? 'week' : 'session'} ${row.week}` : ''
  const summaries: StudySummary[] = results.map((r) => ({
    id: r.dataset_id,
    name: r.study_name,
    cellType: r.cell_type,
    cells: r.rows.map((x) => ({ dose: x.dose, week: x.week, value: x.log2FoldChange, significant: x.padj != null && x.padj < 0.05 })),
  }))
  const pickStudy = (id: string) => {
    setSelected(id)
    marks.clear()
  }
  const caption =
    row && current ? (
      <MarkCaption
        label={`${row.dose ? `${doseRateLabel(current.dataset_id, row.dose)} · ` : ''}${current.x_axis === 'week' ? 'week' : 'session'} ${row.week} · log2FC ${fmt(row.log2FoldChange)} · padj ${fmtP(row.padj)}`}
        question={`In ${current.study_name}, ${view.gene} at ${where} has log2FC ${fmt(row.log2FoldChange)} (padj ${fmtP(row.padj)}). What could explain this, and which hypotheses does it bear on?`}
        fromAnswer={marks.fromAnswer}
        onClear={marks.clear}
      />
    ) : current ? (
      <p className="mt-1 text-center text-[11px] text-muted-foreground">{HINT}</p>
    ) : null

  return (
    <Frame
      title={`${view.gene} · bulk RNA-seq`}
      subtitle={results.length > 1 ? `${results.length} studies; pick one to chart` : undefined}
      // Open the explorer on the study shown here, not just the gene.
      open={{
        to: hrefWith('/expression', current ? { gene: view.gene, study: current.dataset_id } : { gene: view.gene }),
        label: 'Gene Explorer',
      }}
      csv={current ? () => current.rows.map((r) => ({ study: current.study_name, dataset_id: current.dataset_id, ...r })) : undefined}
      // The heatmap has its own hint; the table needs no selection line.
      caption={mode === 'table' || (mode === 'heatmap' && !row) ? null : caption}
    >
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!error && !data && <Spinner />}
      {current && (
        <div className="mb-2 flex justify-end">
          <ViewSwitch mode={mode} onChange={setMode} />
        </div>
      )}
      {mode !== 'heatmap' && <StudyChips studies={summaries} current={current?.dataset_id} onPick={pickStudy} />}
      {current && mode === 'heatmap' && (
        <StudyHeatmaps
          studies={summaries}
          current={current.dataset_id}
          mark={row ? mark : null}
          valueLabel="log2FC"
          onPick={(id, m) => {
            setSelected(id)
            if (m) marks.set(m)
            else marks.clear()
          }}
        />
      )}
      {current && mode === 'table' && (
        <div className="max-h-96 overflow-auto rounded border">
          <ExpressionTable rows={current.rows} gene={current.gene} datasetId={current.dataset_id} />
        </div>
      )}
      {current && mode === 'bars' && (
        <ExpressionChart
          rows={current.rows}
          gene={current.gene}
          datasetId={current.dataset_id}
          xAxis={current.x_axis}
          grouping={current.grouping}
          selected={row ? mark : null}
          onSelect={marks.select}
        />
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
  const [selected, setSelected] = useState<string | null>(view.focus?.dataset_id ?? null)
  const marks = useMark(focusMark(view.focus))
  const [mode, setMode] = useChartView()

  useEffect(() => {
    const ac = new AbortController()
    fetchPathwayAllStudies(view.library, view.term, ac.signal).then(setData, (e: Error) => e.name !== 'AbortError' && setError(e.message))
    return () => ac.abort()
  }, [view.library, view.term])

  const results = data?.results.filter((r) => !view.datasets.length || view.datasets.includes(r.dataset_id)) ?? []
  const current = results.find((r) => r.dataset_id === selected) ?? results[0]
  const mark = marks.fromAnswer && current?.dataset_id !== view.focus?.dataset_id ? null : marks.mark
  const row = current && mark ? current.rows.find((r) => r.dose === mark.dose && r.week === mark.week) : undefined
  const libraryLabel = LIBRARY_LABELS[view.library] ?? view.library
  const summaries: StudySummary[] = results.map((r) => ({
    id: r.dataset_id,
    name: r.study_name,
    cellType: r.cell_type,
    cells: r.rows.map((x) => ({ dose: x.dose, week: x.week, value: x.nes, significant: x.fdr != null && x.fdr < 0.05 })),
  }))
  const pickStudy = (id: string) => {
    setSelected(id)
    marks.clear()
  }

  useReportChart(
    current ? { kind: 'pathway', term: view.term, library: view.library, dataset_id: current.dataset_id, mark: row ? mark : null } : null,
  )

  const caption =
    row && current ? (
      <MarkCaption
        label={`${doseRateLabel(current.dataset_id, row.dose)} · week ${row.week} · NES ${fmt(row.nes)} · FDR ${fmtP(row.fdr)}`}
        question={`In ${current.study_name}, the ${view.term} pathway (${libraryLabel}) at ${row.dose}, week ${row.week} has NES ${fmt(row.nes)} (FDR ${fmtP(row.fdr)}). What could explain this, and which hypotheses does it bear on?`}
        fromAnswer={marks.fromAnswer}
        onClear={marks.clear}
      />
    ) : current ? (
      <p className="mt-1 text-center text-[11px] text-muted-foreground">{HINT}</p>
    ) : null

  return (
    <Frame
      title={`${view.term} · ${libraryLabel}`}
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
      csv={current ? () => current.rows.map((r) => ({ study: current.study_name, dataset_id: current.dataset_id, term: view.term, ...r })) : undefined}
      // The heatmap has its own hint; the table needs no selection line.
      caption={mode === 'table' || (mode === 'heatmap' && !row) ? null : caption}
    >
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!error && !data && <Spinner />}
      {current && (
        <div className="mb-2 flex justify-end">
          <ViewSwitch mode={mode} onChange={setMode} />
        </div>
      )}
      {mode !== 'heatmap' && <StudyChips studies={summaries} current={current?.dataset_id} onPick={pickStudy} />}
      {current && mode === 'heatmap' && (
        <StudyHeatmaps
          studies={summaries}
          current={current.dataset_id}
          mark={row ? mark : null}
          valueLabel="NES"
          onPick={(id, m) => {
            setSelected(id)
            if (m) marks.set(m)
            else marks.clear()
          }}
        />
      )}
      {current && data && mode === 'table' && (
        <div className="max-h-96 overflow-auto rounded border">
          <PathwayTable rows={current.rows} term={data.term} datasetId={current.dataset_id} />
        </div>
      )}
      {current && data && mode === 'bars' && (
        <PathwayChart rows={current.rows} term={data.term} datasetId={current.dataset_id} selected={row ? mark : null} onSelect={marks.select} />
      )}
    </Frame>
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
  const marks = useMark(focusMark(view.focus))
  const mark = marks.mark
  const row = data && mark ? data.rows.find((r) => r.dose === mark.dose && r.phase === mark.phase) : undefined

  useReportChart(data ? { kind: 'scrna_gene', gene: view.gene, mark: row ? mark : null } : null)

  // No padj in the caption or question: the page warns those p-values treat
  // cells as replicates.
  const caption =
    row ? (
      <MarkCaption
        label={`${scrnaDoseTick(row.dose)} · ${scrnaPhaseLabel(row.phase)} · avg log2FC (KO vs WT) ${fmt(row.avg_log2fc)}`}
        question={`In the RPE1 Experiment 4 single-cell data, ${view.gene} at ${scrnaDoseTick(row.dose)} in ${scrnaPhaseLabel(row.phase)} cells has avg log2FC ${fmt(row.avg_log2fc)} (CDKN1A knockout vs wild type). What could explain this difference, and which hypotheses does it bear on?`}
        fromAnswer={marks.fromAnswer}
        // The tool picks this one by size alone: these p-values treat cells as replicates.
        focusLabel="Largest KO-vs-WT difference:"
        onClear={marks.clear}
      />
    ) : data ? (
      <p className="mt-1 text-center text-[11px] text-muted-foreground">{HINT}</p>
    ) : null

  return (
    <Frame
      title={`${view.gene} · single cell`}
      subtitle={SCRNA_SUBTITLE}
      open={{ to: hrefWith('/single-cell', { gene: view.gene }), label: 'Single Cell' }}
      csv={data ? () => data.rows.map((r) => ({ gene: data.gene, ...r })) : undefined}
      table={data ? <ScrnaGeneTable gene={data.gene} rows={data.rows} absent={data.absent} /> : undefined}
      caption={caption}
    >
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!error && !data && <Spinner />}
      {data && <ScrnaGeneChart gene={data.gene} rows={data.rows} selected={row ? mark : null} onSelect={marks.select} />}
    </Frame>
  )
}

function ScrnaPathwayView({ view }: { view: ScrnaPathwayViewRef }) {
  const { data, error } = useFetched<ScrnaPathwayResponse>(`${view.collection}/${view.pathway}`, (signal) =>
    fetchScrnaPathway(view.collection, view.pathway, 'contrast', signal),
  )
  const marks = useMark(focusMark(view.focus))
  const mark = marks.mark
  const row = data && mark ? data.rows.find((r) => r.dose === mark.dose && r.phase === mark.phase) : undefined
  const label = data?.label ?? view.pathway

  useReportChart(data ? { kind: 'scrna_pathway', pathway: view.pathway, collection: view.collection, mark: row ? mark : null } : null)

  const caption =
    row ? (
      <MarkCaption
        label={`${scrnaDoseTick(row.dose)} · ${scrnaPhaseLabel(row.phase)} · NES ${fmt(row.nes)} · padj ${fmtP(row.padj)}`}
        question={`In the RPE1 Experiment 4 single-cell data, ${label} at ${scrnaDoseTick(row.dose)} in ${scrnaPhaseLabel(row.phase)} cells has NES ${fmt(row.nes)} (CDKN1A knockout vs wild type). What could explain this, and which hypotheses does it bear on?`}
        fromAnswer={marks.fromAnswer}
        onClear={marks.clear}
      />
    ) : data ? (
      <p className="mt-1 text-center text-[11px] text-muted-foreground">{HINT}</p>
    ) : null

  return (
    <Frame
      title={`${label} · single cell`}
      subtitle={SCRNA_SUBTITLE}
      open={{ to: hrefWith('/single-cell', { pathway: view.pathway, collection: view.collection }), label: 'Single Cell' }}
      csv={data ? () => data.rows.map((r) => ({ pathway: data.pathway, ...r })) : undefined}
      table={data ? <ScrnaPathwayTable pathway={data.pathway} rows={data.rows} abc={false} /> : undefined}
      caption={caption}
    >
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!error && !data && <Spinner />}
      {data && <ScrnaPathwayDoseChart label={data.label} rows={data.rows} selected={row ? mark : null} onSelect={marks.select} />}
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
      csv={data ? () => data.libraries.map((r) => ({ ...r })) : undefined}
      table={data ? <MutationTable rows={data.libraries} /> : undefined}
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
