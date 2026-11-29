import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import ScrnaGeneTable from '@/components/ScrnaGeneTable'
import { ScrnaGeneChart } from '@/components/ScrnaCharts'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { ScrnaGeneResponse } from '@/lib/api'
import { SCRNA_PHASES } from '@/lib/scrna'

type PhaseId = (typeof SCRNA_PHASES)[number]['id']

interface Props {
  /** Null when the gene is not in any single-cell contrast. */
  result: ScrnaGeneResponse | null
  gene: string
  expanded: boolean
  onToggle: () => void
}

/**
 * RPE1 Experiment 4 single-cell row for the Gene Explorer: KO versus WT within
 * one cell-cycle phase at a time, at 0, 0.003, 0.03, and 0.3 Gy (week 9).
 */
export default function ScrnaGeneSection({ result, gene, expanded, onToggle }: Props) {
  const [phase, setPhase] = useState<PhaseId>('G1')
  const rows = result?.rows.filter((row) => row.phase === phase) ?? []
  const absent = result?.absent.filter((item) => item.phase === phase) ?? []

  return (
    <div className="rounded-lg border bg-card overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-muted/50 transition-colors"
      >
        {expanded ? (
          <ChevronDown className="h-4 w-4 mt-1 text-muted-foreground shrink-0" />
        ) : (
          <ChevronRight className="h-4 w-4 mt-1 text-muted-foreground shrink-0" />
        )}
        <div className="flex-1 min-w-0">
          <div>
            <span className="font-medium">RPE1 Experiment 4 — Single Cell, KO vs WT by cell-cycle phase</span>
            <span className="ml-2 text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">RPE1</span>
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            Week 9, Parse scRNA-seq · 0, 0.003, 0.03, 0.3 Gy · G1, S, G2/M
          </div>
        </div>
        <span className="text-xs text-muted-foreground shrink-0">
          {result ? `${result.rows.length} rows` : 'not tested'}
        </span>
      </button>

      {expanded && (
        <div className="border-t px-4 py-4 space-y-4">
          {!result ? (
            <p className="text-sm text-muted-foreground">
              {gene} is not in the single-cell tables. FindMarkers omits a gene when its
              |avg log2FC| is below 0.1, or when it is detected in fewer than 5% of cells in both groups.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm font-medium">Phase:</span>
                <div className="inline-flex rounded-md border border-input p-0.5" role="group" aria-label="Cell-cycle phase">
                  {SCRNA_PHASES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={phase === item.id}
                      onClick={() => setPhase(item.id)}
                      className={phase === item.id
                        ? 'rounded-sm bg-primary px-3 py-1 text-sm font-medium text-primary-foreground'
                        : 'rounded-sm px-3 py-1 text-sm font-medium text-muted-foreground hover:text-foreground'}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <Link to="/single-cell" className="ml-auto text-xs text-primary underline underline-offset-4 hover:no-underline">
                  Single-cell page
                </Link>
              </div>
              <p className="text-xs text-muted-foreground">
                Each bar is KO versus WT among cells in the selected phase only. There is no wild-type
                comparison at 3 or 6 Gy: those wild-type cultures had become knockout by week 4.
                {absent.length > 0 && ` Not reported at dose ${absent.map((item) => item.dose).join(', ')} in this phase.`}
              </p>
              <Tabs key={phase} defaultValue="chart">
                <TabsList>
                  <TabsTrigger value="chart">Chart</TabsTrigger>
                  <TabsTrigger value="table">Statistics</TabsTrigger>
                </TabsList>
                <TabsContent value="chart" className="mt-4">
                  <ScrnaGeneChart gene={result.gene} rows={rows} phases={[phase]} />
                </TabsContent>
                <TabsContent value="table" className="mt-4">
                  <ScrnaGeneTable gene={result.gene} rows={rows} absent={absent} />
                </TabsContent>
              </Tabs>
            </>
          )}
        </div>
      )}
    </div>
  )
}
