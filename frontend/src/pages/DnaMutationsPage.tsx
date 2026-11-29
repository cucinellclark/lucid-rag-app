import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import MutationChart from '@/components/MutationChart'
import MutationTable from '@/components/MutationTable'
import { fetchRpe1Mutations, type MutationsResponse } from '@/lib/api'

export default function DnaMutationsPage() {
  const [data, setData] = useState<MutationsResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetchRpe1Mutations(controller.signal)
      .then(setData)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setError(err instanceof Error ? err.message : 'An error occurred')
      })
    return () => controller.abort()
  }, [])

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
          <h1 className="text-xl font-semibold">RPE1 DNA mutations</h1>
        </div>
      </div>

      <div className="max-w-[88rem] mx-auto px-4 py-6 space-y-6">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30 p-4">
            <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
          </div>
        )}

        {!data && !error && (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            <span className="ml-3 text-muted-foreground">Loading mutation counts...</span>
          </div>
        )}

        {data && (
          <>
            <div className="rounded-lg border bg-card px-4 py-4">
              <MutationChart libraries={data.libraries} missing={data.missing} />
              <p className="mt-4 text-sm text-muted-foreground text-center max-w-4xl mx-auto">
                Each bar is SNPs plus indels absent from the unirradiated controls. Experiments 1 and 2
                use five d0 controls; experiments 3 and 4 use three. Experiment 4 is the genotype-matched
                call set. Hatched bars are WT_DNA_dJ_week_5, DNA_WT_dI_week_9, and DNA_WT_dJ_week_9,
                labeled with the original wild-type filename; they are knockout at the CDKN1A nick and
                were called against knockout d0. Experiment 3 is missing 1 mGy/hr at week 5 (1_wk5)
                because the RUFUS job crashed in Overlap. Experiment 1 week 4 is replicate 1 only.
                Structural variants are not in the bars. Low dose codes, including dF and dH, were poorly
                delivered; the axis keeps the codes.
              </p>
            </div>
            <MutationTable rows={data.libraries} />
          </>
        )}
      </div>
    </div>
  )
}
