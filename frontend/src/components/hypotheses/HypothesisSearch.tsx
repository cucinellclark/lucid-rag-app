import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { TYPE_META, type HypothesisGraph } from '@/lib/hypotheses'

/** Jump to any node in the hypothesis network by label, id or blurb. */
export default function HypothesisSearch({ graph }: { graph: HypothesisGraph }) {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const results = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (t.length < 2) return []
    const order = { aim: 0, phyp: 1, orq: 2, hyp: 3, ghyp: 4 }
    return graph.nodes
      .filter((n) => `${n.id} ${n.label} ${n.blurb ?? ''} ${n.rationale ?? ''}`.toLowerCase().includes(t))
      .sort((a, b) => order[a.type] - order[b.type])
      .slice(0, 12)
  }, [q, graph])

  const go = (id: string) => {
    setQ('')
    navigate(`/hypotheses/${id}`)
  }

  return (
    <div className="relative w-full max-w-sm">
      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setActive(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, results.length - 1))
          else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0))
          else if (e.key === 'Enter' && results[active]) go(results[active].id)
          else if (e.key === 'Escape') setQ('')
          else return
          e.preventDefault()
        }}
        placeholder="Find a hypothesis or open problem…"
        aria-label="Search hypotheses"
        className="h-9 w-full rounded-md border bg-background pl-8 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      {results.length > 0 && (
        <ul className="absolute z-30 mt-1 max-h-96 w-full overflow-auto rounded-md border bg-popover p-1 shadow-md" role="listbox">
          {results.map((n, i) => (
            <li
              key={n.id}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault()
                go(n.id)
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 text-sm ${i === active ? 'bg-muted' : ''}`}
            >
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: TYPE_META[n.type].color }} />
              <span className="line-clamp-2">{n.label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
