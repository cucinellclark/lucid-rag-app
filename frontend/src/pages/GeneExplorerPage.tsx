import { Fragment, useState, useCallback, useEffect, useRef, type ReactNode } from 'react'
import AskAboutLink from '@/components/chat/AskAboutLink'
import { useSearchParams } from 'react-router-dom'
import { ChevronDown, ChevronRight } from 'lucide-react'
import GeneSearch from '@/components/GeneSearch'
import DoseRateTable from '@/components/DoseRateTable'
import ExpressionChart from '@/components/ExpressionChart'
import ExpressionTable from '@/components/ExpressionTable'
import PathwayBrowser, { PATHWAY_LIBRARIES, type PathwayLibraryId } from '@/components/PathwayBrowser'
import PathwayChart from '@/components/PathwayChart'
import PathwayTable from '@/components/PathwayTable'
import ScrnaGeneSection from '@/components/ScrnaGeneSection'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  fetchGeneAllStudies,
  fetchPathwayAllStudies,
  fetchScrnaGene,
  type ScrnaGeneResponse,
  type AllStudiesExpressionResponse,
  type AllStudiesPathwayResponse,
} from '@/lib/api'
import { compareDoses, doseRateFor } from '@/lib/doseRates'

type Mode = 'gene' | 'pathway'

/** Expanded-state key for the single-cell row. */
const SCRNA_KEY = 'scrna_exp4'
/** The single-cell row is drawn right after this bulk study. */
const SCRNA_AFTER = 'rpe1_ko_vs_wt'

function dosesIn(rows: { dose: string | null }[]): string[] {
  return Array.from(new Set(rows.map((row) => row.dose).filter((dose): dose is string => Boolean(dose)))).sort(compareDoses)
}

interface StudySectionProps {
  datasetId: string
  studyName: string
  cellType: string | null
  rowCount: number
  doses: string[]
  doseRows: { dose: string | null }[]
  expanded: boolean
  onToggle: () => void
  chart: ReactNode
  table: ReactNode
}

function StudySection({
  datasetId,
  studyName,
  cellType,
  rowCount,
  doses,
  doseRows,
  expanded,
  onToggle,
  chart,
  table,
}: StudySectionProps) {
  return (
    <div id={`study-${datasetId}`} className="scroll-mt-16 rounded-lg border bg-card overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-start gap-3 px-4 py-3 text-left
                   hover:bg-muted/50 transition-colors"
      >
        {expanded ? (
          <ChevronDown className="h-4 w-4 mt-1 text-muted-foreground shrink-0" />
        ) : (
          <ChevronRight className="h-4 w-4 mt-1 text-muted-foreground shrink-0" />
        )}
        <div className="flex-1 min-w-0">
          <div>
            <span className="font-medium">{studyName}</span>
            {cellType && (
              <span className="ml-2 text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                {cellType}
              </span>
            )}
          </div>
          {doses.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
              {doses.map((dose) => {
                const rate = doseRateFor(datasetId, dose)
                const code = rate.campaignCode ? `${rate.code} (${rate.campaignCode})` : rate.code
                return (
                  <span key={dose} className="whitespace-nowrap">
                    <span className="font-mono text-foreground">{code}</span>
                    {' '}pred {rate.predictedMgyPerH} · meas {rate.measuredMgyPerH}
                  </span>
                )
              })}
            </div>
          )}
        </div>
        <span className="text-xs text-muted-foreground shrink-0">
          {rowCount} rows
        </span>
      </button>

      {expanded && (
        <div className="border-t px-4 py-4">
          <DoseRateTable datasetId={datasetId} rows={doseRows} />
          <Tabs defaultValue="chart">
            <TabsList>
              <TabsTrigger value="chart">Chart</TabsTrigger>
              <TabsTrigger value="table">Statistics</TabsTrigger>
            </TabsList>
            <TabsContent value="chart" className="mt-4">
              {chart}
            </TabsContent>
            <TabsContent value="table" className="mt-4">
              {table}
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  )
}

export default function GeneExplorerPage() {
  const [mode, setMode] = useState<Mode>('gene')
  const [geneInput, setGeneInput] = useState('')
  const [pathwayLibrary, setPathwayLibrary] = useState<PathwayLibraryId>('MSigDB_Hallmark_2020')
  const [geneResult, setGeneResult] = useState<AllStudiesExpressionResponse | null>(null)
  const [scrnaResult, setScrnaResult] = useState<ScrnaGeneResponse | null>(null)
  const [pathwayResult, setPathwayResult] = useState<AllStudiesPathwayResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const pathwayRequest = useRef(0)
  // Same guard for genes: only the latest lookup may set the page and the URL,
  // so a slow earlier gene cannot overwrite a newer one.
  const geneRequest = useRef(0)

  // The URL holds the current search (?gene=, or ?pathway=&library=) so it can
  // be linked to, for example from chat. lastUrlSearch is the search last read
  // from or written to the URL, so writing it back does not start a new load.
  const [searchParams, setSearchParams] = useSearchParams()
  const lastUrlSearch = useRef<string | null>(null)
  const writeUrl = useCallback((params: Record<string, string>) => {
    lastUrlSearch.current = new URLSearchParams(params).toString()
    setSearchParams(params, { replace: true })
  }, [setSearchParams])

  const selectMode = (next: Mode) => {
    if (next === mode) return
    setMode(next)
    setError(null)
    setExpanded({})
  }

  // Open one study and bring it into view: a chat "Open in Gene Explorer" link
  // names the study (?study=<dataset_id>) the chat was showing.
  const focusStudy = useCallback((study: string | null) => {
    setExpanded(study ? { [study]: true } : {})
    if (study) {
      requestAnimationFrame(() =>
        document.getElementById(`study-${study}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      )
    }
  }, [])

  const doPlotGene = useCallback(async (gene?: string, study: string | null = null) => {
    const g = (gene ?? geneInput).trim()
    if (!g) return

    const request = ++geneRequest.current
    setLoading(true)
    setError(null)
    setGeneResult(null)
    setScrnaResult(null)

    try {
      // A gene missing from the single-cell tables is not an error for the page.
      const [data, scrna] = await Promise.all([
        fetchGeneAllStudies(g),
        fetchScrnaGene(g).catch(() => null),
      ])
      if (request !== geneRequest.current) return
      setGeneResult(data)
      setScrnaResult(scrna)
      setGeneInput(data.gene)
      const focus = study && data.results.some((r) => r.dataset_id === study) ? study : null
      focusStudy(focus)
      writeUrl(focus ? { gene: data.gene, study: focus } : { gene: data.gene })
    } catch (err: unknown) {
      if (request !== geneRequest.current) return
      if (err instanceof Error) {
        setError(err.message)
      } else {
        setError('An error occurred')
      }
    } finally {
      if (request === geneRequest.current) setLoading(false)
    }
  }, [geneInput, writeUrl, focusStudy])

  const doPlotPathway = useCallback(async (library: PathwayLibraryId, term: string, study: string | null = null) => {
    const request = ++pathwayRequest.current
    setLoading(true)
    setError(null)
    setPathwayResult(null)

    try {
      const data = await fetchPathwayAllStudies(library, term)
      if (request !== pathwayRequest.current) return
      setPathwayResult(data)
      const focus = study && data.results.some((r) => r.dataset_id === study) ? study : null
      focusStudy(focus)
      writeUrl(focus ? { pathway: data.term, library, study: focus } : { pathway: data.term, library })
    } catch (err: unknown) {
      if (request !== pathwayRequest.current) return
      if (err instanceof Error) {
        setError(err.message)
      } else {
        setError('An error occurred')
      }
    } finally {
      if (request === pathwayRequest.current) setLoading(false)
    }
  }, [writeUrl, focusStudy])

  // Run the search the URL asks for: on load, and when a link changes it.
  useEffect(() => {
    const key = searchParams.toString()
    if (key === lastUrlSearch.current) return
    lastUrlSearch.current = key
    const gene = searchParams.get('gene')?.trim()
    const term = searchParams.get('pathway')?.trim()
    const libraryParam = searchParams.get('library')
    const study = searchParams.get('study')?.trim() || null
    if (gene) {
      setMode('gene')
      setGeneInput(gene)
      void doPlotGene(gene, study)
    } else if (term) {
      const library = PATHWAY_LIBRARIES.find((l) => l.id === libraryParam)?.id ?? 'MSigDB_Hallmark_2020'
      setMode('pathway')
      setPathwayLibrary(library)
      void doPlotPathway(library, term, study)
    }
    // doPlotGene changes with the typed input; only the URL should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const handleGeneSelect = useCallback((gene: string) => {
    setGeneInput(gene)
    setTimeout(() => doPlotGene(gene), 0)
  }, [doPlotGene])

  const handleLibraryChange = (library: PathwayLibraryId) => {
    pathwayRequest.current += 1
    setPathwayLibrary(library)
    setPathwayResult(null)
    setError(null)
    setLoading(false)
    setExpanded({})
  }

  const toggleExpanded = (datasetId: string) => {
    setExpanded((prev) => ({ ...prev, [datasetId]: !prev[datasetId] }))
  }

  const resultCount = mode === 'gene'
    ? (geneResult ? geneResult.results.length + 1 : undefined)
    : pathwayResult?.results.length
  const resultLabel = mode === 'gene' ? geneResult?.gene : pathwayResult?.term
  const datasetIds = mode === 'gene'
    ? [...(geneResult?.results.map((study) => study.dataset_id) ?? []), SCRNA_KEY]
    : pathwayResult?.results.map((study) => study.dataset_id) ?? []

  const expandAll = () => {
    const next: Record<string, boolean> = {}
    datasetIds.forEach((id) => { next[id] = true })
    setExpanded(next)
  }

  const collapseAll = () => {
    setExpanded({})
  }

  const showingResult = mode === 'gene' ? geneResult : pathwayResult

  const scrnaSection = geneResult ? (
    <ScrnaGeneSection
      result={scrnaResult}
      gene={geneResult.gene}
      expanded={expanded[SCRNA_KEY] ?? false}
      onToggle={() => toggleExpanded(SCRNA_KEY)}
    />
  ) : null

  return (
    <div className="bg-background">
      <div className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center gap-4">
          <h1 className="text-xl font-semibold">Gene Explorer</h1>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        <div className="rounded-lg border bg-card p-4 space-y-3">
          <div className="inline-flex rounded-md border border-input p-0.5" role="group" aria-label="Search mode">
            {([
              ['gene', 'Gene'],
              ['pathway', 'Pathway'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                onClick={() => selectMode(id)}
                className={mode === id
                  ? 'rounded-sm bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground'
                  : 'rounded-sm px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground'}
              >
                {label}
              </button>
            ))}
          </div>
          {mode === 'gene' ? (
            <div className="flex items-center gap-3">
              <label className="text-sm font-medium text-foreground shrink-0">Gene:</label>
              <GeneSearch
                value={geneInput}
                onChange={setGeneInput}
                onSelect={handleGeneSelect}
                onSubmit={() => doPlotGene()}
              />
            </div>
          ) : (
            <PathwayBrowser
              library={pathwayLibrary}
              selectedTerm={pathwayResult?.library === pathwayLibrary ? pathwayResult.term : null}
              onLibraryChange={handleLibraryChange}
              onSelect={doPlotPathway}
            />
          )}
        </div>

        {loading && (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            <span className="ml-3 text-muted-foreground">
              {mode === 'gene' ? 'Loading expression data...' : 'Loading pathway scores...'}
            </span>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30 p-4">
            <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
          </div>
        )}

        {showingResult && !loading && resultLabel && resultCount != null && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">
                {resultLabel} — {resultCount} {resultCount === 1 ? 'study' : 'studies'}
              </h2>
              <div className="flex gap-2">
                <AskAboutLink
                  question={
                    mode === 'gene'
                      ? `How does ${resultLabel} expression change with dose and time across the LUCID bulk RNA-seq studies, and which hypotheses does that bear on?`
                      : `How does the ${resultLabel} pathway score change with dose and time across the LUCID studies, and which hypotheses does that bear on?`
                  }
                />
                <button
                  onClick={expandAll}
                  className="rounded-md border border-input bg-background px-3 py-1.5 text-xs
                             font-medium hover:bg-accent hover:text-accent-foreground transition-colors"
                >
                  Expand All
                </button>
                <button
                  onClick={collapseAll}
                  className="rounded-md border border-input bg-background px-3 py-1.5 text-xs
                             font-medium hover:bg-accent hover:text-accent-foreground transition-colors"
                >
                  Collapse All
                </button>
              </div>
            </div>

            {mode === 'gene' && geneResult?.results.map((studyResult) => (
              <Fragment key={studyResult.dataset_id}>
              <StudySection
                datasetId={studyResult.dataset_id}
                studyName={studyResult.study_name}
                cellType={studyResult.cell_type}
                rowCount={studyResult.rows.length}
                doses={dosesIn(studyResult.rows)}
                doseRows={studyResult.rows}
                expanded={expanded[studyResult.dataset_id] ?? false}
                onToggle={() => toggleExpanded(studyResult.dataset_id)}
                chart={
                  <ExpressionChart
                    rows={studyResult.rows}
                    gene={studyResult.gene}
                    datasetId={studyResult.dataset_id}
                    xAxis={studyResult.x_axis}
                    grouping={studyResult.grouping}
                  />
                }
                table={
                  <ExpressionTable
                    rows={studyResult.rows}
                    gene={studyResult.gene}
                    datasetId={studyResult.dataset_id}
                  />
                }
              />
              {studyResult.dataset_id === SCRNA_AFTER && scrnaSection}
              </Fragment>
            ))}
            {mode === 'gene' && geneResult
              && !geneResult.results.some((study) => study.dataset_id === SCRNA_AFTER)
              && scrnaSection}

            {mode === 'pathway' && pathwayResult?.results.map((studyResult) => (
              <StudySection
                key={studyResult.dataset_id}
                datasetId={studyResult.dataset_id}
                studyName={studyResult.study_name}
                cellType={studyResult.cell_type}
                rowCount={studyResult.rows.length}
                doses={dosesIn(studyResult.rows)}
                doseRows={studyResult.rows}
                expanded={expanded[studyResult.dataset_id] ?? false}
                onToggle={() => toggleExpanded(studyResult.dataset_id)}
                chart={
                  <PathwayChart
                    rows={studyResult.rows}
                    term={pathwayResult.term}
                    datasetId={studyResult.dataset_id}
                  />
                }
                table={
                  <PathwayTable
                    rows={studyResult.rows}
                    term={pathwayResult.term}
                    datasetId={studyResult.dataset_id}
                  />
                }
              />
            ))}
          </div>
        )}

        {!showingResult && !loading && !error && mode === 'gene' && (
          <div className="text-center py-16 text-muted-foreground">
            <p className="text-lg">Search for a gene to view differential expression across all studies</p>
            <p className="text-sm mt-2">
              Try genes like <strong>VIM</strong>, <strong>TP53</strong>, <strong>CDKN1A</strong>, or <strong>GAPDH</strong>
            </p>
          </div>
        )}

        {!showingResult && !loading && !error && mode === 'pathway' && (
          <div className="text-center py-6 text-muted-foreground">
            <p>Select a gene set to view enrichment across all studies</p>
          </div>
        )}
      </div>
    </div>
  )
}
