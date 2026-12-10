import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import GeneSearch from '@/components/GeneSearch'
import AskAboutLink from '@/components/chat/AskAboutLink'
import ScrnaOverview from '@/components/ScrnaOverview'
import ScrnaPathwayBrowser from '@/components/ScrnaPathwayBrowser'
import ScrnaGeneTable from '@/components/ScrnaGeneTable'
import ScrnaPathwayTable from '@/components/ScrnaPathwayTable'
import { ScrnaAbcChart, ScrnaGeneChart, ScrnaPathwayDoseChart } from '@/components/ScrnaCharts'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  fetchScrnaGene,
  fetchScrnaPathway,
  searchScrnaGenes,
  type ScrnaGeneResponse,
  type ScrnaPathwayResponse,
} from '@/lib/api'
import { SCRNA_COLLECTIONS, scrnaPhaseLabel, type ScrnaCollectionId, type ScrnaSource } from '@/lib/scrna'

type Mode = 'overview' | 'gene' | 'pathway'

async function searchGeneNames(query: string, limit: number, signal?: AbortSignal): Promise<string[]> {
  const data = await searchScrnaGenes(query, limit, signal)
  return data.genes
}

export default function SingleCellPage() {
  const [mode, setMode] = useState<Mode>('overview')
  const [geneInput, setGeneInput] = useState('')
  const [collection, setCollection] = useState<ScrnaCollectionId>('hallmark')
  const [source, setSource] = useState<ScrnaSource>('contrast')
  const [geneResult, setGeneResult] = useState<ScrnaGeneResponse | null>(null)
  const [pathwayResult, setPathwayResult] = useState<ScrnaPathwayResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requestId = useRef(0)

  // The URL holds the current search (?gene=, or ?pathway=&collection=, plus
  // source=abc for the pooled view) so it can be linked to, for example from
  // chat. lastUrlSearch stops writing the URL from starting a new load.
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
  }

  const doPlotGene = useCallback(async (gene?: string) => {
    const requested = (gene ?? geneInput).trim()
    if (!requested) return
    const request = ++requestId.current
    setLoading(true)
    setError(null)
    setGeneResult(null)
    try {
      const data = await fetchScrnaGene(requested)
      if (request !== requestId.current) return
      setGeneResult(data)
      setGeneInput(data.gene)
      writeUrl({ gene: data.gene })
    } catch (err: unknown) {
      if (request !== requestId.current) return
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      if (request === requestId.current) setLoading(false)
    }
  }, [geneInput, writeUrl])

  const doPlotPathway = useCallback(async (library: ScrnaCollectionId, pathway: string, view: ScrnaSource) => {
    const request = ++requestId.current
    setLoading(true)
    setError(null)
    setPathwayResult(null)
    try {
      const data = await fetchScrnaPathway(library, pathway, view)
      if (request !== requestId.current) return
      setPathwayResult(data)
      writeUrl({
        pathway: data.pathway,
        collection: data.collection,
        ...(data.source === 'abc' ? { source: 'abc' } : {}),
      })
    } catch (err: unknown) {
      if (request !== requestId.current) return
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      if (request === requestId.current) setLoading(false)
    }
  }, [writeUrl])

  // Run the search the URL asks for: on load, and when a link changes it.
  useEffect(() => {
    const key = searchParams.toString()
    if (key === lastUrlSearch.current) return
    lastUrlSearch.current = key
    const gene = searchParams.get('gene')?.trim()
    const pathway = searchParams.get('pathway')?.trim()
    if (gene) {
      setMode('gene')
      setGeneInput(gene)
      void doPlotGene(gene)
    } else if (pathway) {
      const next = SCRNA_COLLECTIONS.find((c) => c.id === searchParams.get('collection'))?.id ?? 'hallmark'
      const view: ScrnaSource = searchParams.get('source') === 'abc' ? 'abc' : 'contrast'
      setMode('pathway')
      setCollection(next)
      setSource(view)
      void doPlotPathway(next, pathway, view)
    }
    // doPlotGene changes with the typed input; only the URL should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const handleGeneSelect = useCallback((gene: string) => {
    setGeneInput(gene)
    setTimeout(() => doPlotGene(gene), 0)
  }, [doPlotGene])

  const handleCollectionChange = (next: ScrnaCollectionId) => {
    requestId.current += 1
    setCollection(next)
    setPathwayResult(null)
    setError(null)
    setLoading(false)
  }

  const handleSourceChange = (next: ScrnaSource) => {
    requestId.current += 1
    setSource(next)
    setPathwayResult(null)
    setError(null)
    setLoading(false)
  }

  const pathwayMatches =
    pathwayResult != null &&
    pathwayResult.collection === collection &&
    pathwayResult.source === source

  return (
    <div className="bg-background">
      <div className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center gap-4">
          <h1 className="text-xl font-semibold">RPE1 Experiment 4 — Single Cell</h1>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
        <div className="rounded-lg border bg-card p-4 space-y-3">
          <div className="inline-flex rounded-md border border-input p-0.5" role="group" aria-label="Single-cell view">
            {([
              ['overview', 'Overview'],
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

          {mode === 'gene' && (
            <div className="flex items-center gap-3">
              <label className="text-sm font-medium text-foreground shrink-0">Gene:</label>
              <GeneSearch
                value={geneInput}
                onChange={setGeneInput}
                onSelect={handleGeneSelect}
                onSubmit={() => doPlotGene()}
                search={searchGeneNames}
                normalize={(value) => value}
                placeholder="Search for a gene (e.g. CADM1, SLCO1B3, CDKN1A)"
              />
            </div>
          )}

          {mode === 'pathway' && (
            <ScrnaPathwayBrowser
              collection={collection}
              source={source}
              selectedPathway={pathwayMatches ? pathwayResult.pathway : null}
              onCollectionChange={handleCollectionChange}
              onSourceChange={handleSourceChange}
              onSelect={(library, pathway) => doPlotPathway(library, pathway, source)}
            />
          )}
        </div>

        {mode === 'overview' && <ScrnaOverview />}

        {loading && (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            <span className="ml-3 text-muted-foreground">
              {mode === 'gene' ? 'Loading gene contrasts...' : 'Loading pathway scores...'}
            </span>
          </div>
        )}

        {error && mode !== 'overview' && (
          <div className="rounded-lg border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30 p-4">
            <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
          </div>
        )}

        {mode === 'gene' && geneResult && !loading && (
          <div className="rounded-lg border bg-card px-4 py-4 space-y-3">
            {geneResult.absent.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Not reported for {geneResult.absent.map((item) => `${item.dose} ${scrnaPhaseLabel(item.phase)}`).join(', ')}.
                FindMarkers omits a gene when |avg log2 fold change| &lt; 0.1, or when it is detected in fewer than 5% of cells in both wells.
              </p>
            )}
            <Tabs key={geneResult.gene} defaultValue="chart">
              <div className="flex items-center justify-between gap-3">
                <TabsList>
                  <TabsTrigger value="chart">Chart</TabsTrigger>
                  <TabsTrigger value="table">Statistics</TabsTrigger>
                </TabsList>
                <AskAboutLink
                  question={`In the RPE1 Experiment 4 single-cell data, how does ${geneResult.gene} differ between CDKN1A knockout and wild type across doses and cell-cycle phases, and which hypotheses does that bear on?`}
                />
              </div>
              <TabsContent value="chart" className="mt-4">
                <ScrnaGeneChart gene={geneResult.gene} rows={geneResult.rows} />
              </TabsContent>
              <TabsContent value="table" className="mt-4">
                <ScrnaGeneTable
                  gene={geneResult.gene}
                  rows={geneResult.rows}
                  absent={geneResult.absent}
                />
              </TabsContent>
            </Tabs>
          </div>
        )}

        {mode === 'pathway' && pathwayMatches && pathwayResult && !loading && (
          <div className="rounded-lg border bg-card px-4 py-4">
            <Tabs key={`${pathwayResult.source}-${pathwayResult.pathway}`} defaultValue="chart">
              <div className="flex items-center justify-between gap-3">
                <TabsList>
                  <TabsTrigger value="chart">Chart</TabsTrigger>
                  <TabsTrigger value="table">Statistics</TabsTrigger>
                </TabsList>
                <AskAboutLink
                  question={`In the RPE1 Experiment 4 single-cell data, how does the ${pathwayResult.pathway} pathway differ between CDKN1A knockout and wild type across doses, and which hypotheses does that bear on?`}
                />
              </div>
              <TabsContent value="chart" className="mt-4">
                {pathwayResult.source === 'abc' ? (
                  <ScrnaAbcChart label={pathwayResult.label} rows={pathwayResult.rows} />
                ) : (
                  <ScrnaPathwayDoseChart label={pathwayResult.label} rows={pathwayResult.rows} />
                )}
              </TabsContent>
              <TabsContent value="table" className="mt-4">
                <ScrnaPathwayTable
                  pathway={pathwayResult.pathway}
                  rows={pathwayResult.rows}
                  abc={pathwayResult.source === 'abc'}
                />
              </TabsContent>
            </Tabs>
          </div>
        )}

        {mode === 'gene' && !geneResult && !loading && !error && (
          <div className="text-center py-16 text-muted-foreground">
            <p className="text-lg">Search for a gene to plot KO versus WT fold change by dose and phase</p>
            <p className="text-sm mt-2">
              Try <strong>CADM1</strong>, <strong>SLCO1B3</strong>, or <strong>CDKN1A</strong>
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
