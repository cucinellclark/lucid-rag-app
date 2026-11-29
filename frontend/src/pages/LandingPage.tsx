import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, BarChart3, Dna, FileText, FlaskConical, Microscope, ScatterChart, Search } from 'lucide-react'
import HypothesisMap from '@/components/hypotheses/HypothesisMap'
import { Spinner } from '@/components/ui/spinner'
import { useConfig } from '@/hooks/useConfig'
import { TYPE_META, linked, ofType, splitLabel, useHypothesisGraph } from '@/lib/hypotheses'

const TOOLS = [
  { to: '/expression', label: 'Gene Explorer', hint: 'Bulk RNA-seq by gene or pathway', icon: BarChart3 },
  { to: '/single-cell', label: 'Single Cell', hint: 'RPE1 Exp 4 scRNA-seq, week 9', icon: ScatterChart },
  { to: '/mutations', label: 'DNA Mutations', hint: 'RPE1 SNP and indel counts', icon: Dna },
  { to: '/cellpainting', label: 'Cell Painting', hint: 'H2AX and 53BP1 nuclei', icon: Microscope },
  { to: '/experiments', label: 'Experiments', hint: 'Write-ups and joined analyses', icon: FlaskConical },
  { to: '/library', label: 'Library', hint: 'Papers, reports, open problems', icon: FileText },
]

export default function LandingPage() {
  const config = useConfig()
  const ragEnabled = config?.ragEnabled ?? true
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const { graph, error } = useHypothesisGraph()

  return (
    <main className="mx-auto max-w-7xl px-4 pb-10 pt-6">
      {/* Chat prompt: submits to /rag until /chat exists (INTERFACE_PLAN.md, Phase 2). */}
      <form
        className="mx-auto max-w-2xl"
        onSubmit={(e) => {
          e.preventDefault()
          if (q.trim()) navigate(`/rag?q=${encodeURIComponent(q.trim())}`)
        }}
      >
        <h1 className="mb-3 text-center text-2xl font-semibold tracking-tight">LUCID Knowledge Base</h1>
        <div className="flex items-center gap-2 rounded-xl border bg-background px-3 py-2 shadow-sm focus-within:ring-2 focus-within:ring-ring/40">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            disabled={!ragEnabled}
            placeholder={ragEnabled ? 'Ask about low-dose radiation biology, the hypotheses, or the data…' : 'Search is coming soon'}
            aria-label="Ask a question"
            className="h-9 flex-1 bg-transparent text-sm outline-none disabled:cursor-not-allowed"
          />
          <button
            type="submit"
            disabled={!ragEnabled || !q.trim()}
            className="rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-40"
          >
            Ask
          </button>
        </div>
      </form>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-label="Hypotheses">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-base font-semibold">Hypotheses</h2>
            <Link to="/hypotheses" className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
              Explore the map <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="rounded-xl border bg-card p-2">
            {error && <p className="p-4 text-sm text-destructive">{error}</p>}
            {!graph && !error && (
              <div className="flex justify-center py-24">
                <Spinner />
              </div>
            )}
            {graph && <HypothesisMap graph={graph} compact />}
          </div>
        </section>

        <aside className="space-y-8 lg:pt-8">
          {graph && (
            <section aria-label="Aims">
              <h2 className="mb-3 text-base font-semibold">Aims and their rival hypotheses</h2>
              <ul className="space-y-3">
                {ofType(graph, 'aim').map((aim) => (
                  <li key={aim.id}>
                    <Link to={`/hypotheses/${aim.id}`} className="text-sm font-medium hover:underline" style={{ color: TYPE_META.aim.color }}>
                      {aim.label}
                    </Link>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {linked(graph, aim.id, 'has_hypothesis', true).map((h) => {
                        const [code, name] = splitLabel(h.label)
                        return (
                          <Link
                            key={h.id}
                            to={`/hypotheses/${h.id}`}
                            title={name}
                            className="rounded-full px-2 py-0.5 text-xs font-medium text-white hover:opacity-80"
                            style={{ background: TYPE_META.phyp.color }}
                          >
                            {code}
                          </Link>
                        )
                      })}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-label="Data and resources">
            <h2 className="mb-3 text-base font-semibold">Data and resources</h2>
            <ul className="divide-y rounded-lg border">
              {TOOLS.map(({ to, label, hint, icon: Icon }) => (
                <li key={to}>
                  <Link to={to} className="group flex items-center gap-3 px-3 py-2.5 hover:bg-muted/50">
                    <Icon className="h-4 w-4 shrink-0 text-primary" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium group-hover:underline">{label}</span>
                      <span className="block text-xs text-muted-foreground">{hint}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </main>
  )
}
