/** Radial overview of the hypothesis network.

Three rings: the Aims at the centre, each Aim's rival proposal hypotheses on the
middle ring (grouped in an arc behind their Aim), and the open problems on the
outer ring, each placed near the Aims and hypotheses it connects to. Granular
hypotheses are collapsed into a count badge on their proposal hypothesis.
The layout is deterministic, so the map looks the same on every visit. */

import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  TYPE_META,
  linked,
  ofType,
  splitLabel,
  type HNode,
  type HypothesisGraph,
} from '@/lib/hypotheses'
import { cn } from '@/lib/utils'

const W = 1240
const H = 1000
const R_AIM = 105
const R_PHYP = 255
const R_ORQ = 405
const GROUP_GAP = 1.4 // gap between aim groups, in units of one hypothesis slot

interface Placed {
  node: HNode
  x: number
  y: number
  angle: number
}

const polar = (r: number, a: number) => ({ x: r * Math.cos(a), y: r * Math.sin(a) })
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

function circularMean(angles: number[]): number | null {
  if (!angles.length) return null
  const sx = angles.reduce((s, a) => s + Math.cos(a), 0)
  const sy = angles.reduce((s, a) => s + Math.sin(a), 0)
  return Math.hypot(sx, sy) < 1e-6 ? null : Math.atan2(sy, sx)
}

/** Spread angles apart on the circle so neighbours are at least `minSep` apart. */
function relax(items: { id: string; want: number }[], minSep: number): Map<string, number> {
  const pos = items.map((it) => ({ ...it, a: it.want }))
  for (let iter = 0; iter < 400; iter++) {
    pos.sort((p, q) => p.a - q.a)
    let moved = false
    for (let i = 0; i < pos.length; i++) {
      const p = pos[i]
      const q = pos[(i + 1) % pos.length]
      let d = q.a - p.a
      if (i === pos.length - 1) d += 2 * Math.PI
      if (d < minSep) {
        const push = (minSep - d) / 2 + 1e-4
        p.a = wrapAngle(p.a - push)
        q.a = wrapAngle(q.a + push)
        moved = true
      }
    }
    // a weak pull back toward each item's preferred angle
    for (const p of pos) p.a = wrapAngle(p.a + 0.02 * wrapAngle(p.want - p.a))
    if (!moved) break
  }
  return new Map(pos.map((p) => [p.id, p.a]))
}

function layoutMap(g: HypothesisGraph) {
  const aims = ofType(g, 'aim')
  const groups = aims.map((aim) => ({ aim, hyps: linked(g, aim.id, 'has_hypothesis', true) }))
  const slots = groups.reduce((s, gr) => s + gr.hyps.length, 0) + GROUP_GAP * groups.length
  const unit = (2 * Math.PI) / slots

  // Walk round the ring placing each aim's rivals side by side.
  const placed = new Map<string, Placed>()
  const arcs: { aim: HNode; from: number; to: number }[] = []
  let cursor = 0
  const rawAngles: { id: string; a: number }[] = []
  const rawArcs: { aim: HNode; from: number; to: number; mid: number }[] = []
  for (const { aim, hyps } of groups) {
    const start = cursor
    hyps.forEach((h, i) => rawAngles.push({ id: h.id, a: start + i * unit }))
    const end = start + (hyps.length - 1) * unit
    rawArcs.push({ aim, from: start - unit / 2, to: end + unit / 2, mid: (start + end) / 2 })
    cursor = end + unit * (1 + GROUP_GAP)
  }
  // Rotate so Aim 1 points straight up.
  const rot = -Math.PI / 2 - (rawArcs[0]?.mid ?? 0)
  for (const { id, a } of rawAngles) {
    const angle = a + rot
    placed.set(id, { node: g.byId.get(id)!, angle, ...polar(R_PHYP, angle) })
  }
  for (const arc of rawArcs) {
    const angle = arc.mid + rot
    placed.set(arc.aim.id, { node: arc.aim, angle, ...polar(R_AIM, angle) })
    arcs.push({ aim: arc.aim, from: arc.from + rot, to: arc.to + rot })
  }

  // Open problems sit near the aims and hypotheses that point at them.
  const orqs = ofType(g, 'orq')
  const wants = orqs.map((p, i) => {
    const sources = [...linked(g, p.id, 'operationalizes', false), ...linked(g, p.id, 'maps_to', false)]
    const mean = circularMean(sources.map((s) => placed.get(s.id)?.angle).filter((a): a is number => a != null))
    return { id: p.id, want: mean ?? -Math.PI / 2 + (i * 2 * Math.PI) / orqs.length }
  })
  const orqAngles = relax(wants, ((2 * Math.PI) / orqs.length) * 0.82)
  for (const p of orqs) {
    const angle = orqAngles.get(p.id)!
    placed.set(p.id, { node: p, angle, ...polar(R_ORQ, angle) })
  }

  const edges = g.edges.filter(
    (e) => placed.has(e.source) && placed.has(e.target) && e.type !== 'meta',
  )
  return { placed, arcs, edges }
}

function arcPath(r: number, from: number, to: number) {
  const a = polar(r, from)
  const b = polar(r, to)
  const large = to - from > Math.PI ? 1 : 0
  return `M${a.x},${a.y} A${r},${r} 0 ${large} 1 ${b.x},${b.y}`
}

/** A curve between two placed nodes, bowed toward or away from the centre. */
function curve(a: Placed, b: Placed, bow: number) {
  const mx = (a.x + b.x) / 2
  const my = (a.y + b.y) / 2
  const len = Math.hypot(mx, my) || 1
  return `M${a.x},${a.y} Q${mx + (mx / len) * bow},${my + (my / len) * bow} ${b.x},${b.y}`
}

function wrap(text: string, width: number, maxLines: number): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > width && cur) {
      lines.push(cur)
      cur = w
    } else cur = (cur + ' ' + w).trim()
  }
  if (cur) lines.push(cur)
  if (lines.length > maxLines) {
    lines.length = maxLines
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, width - 1).trimEnd() + '…'
  }
  return lines
}

/** Text placed outward from a node, anchored by which side of the circle it is on. */
function OutwardLabel({ p, dist, lines, className }: { p: Placed; dist: number; lines: string[]; className?: string }) {
  const c = Math.cos(p.angle)
  const s = Math.sin(p.angle)
  const anchor = c > 0.35 ? 'start' : c < -0.35 ? 'end' : 'middle'
  const x = p.x + c * dist
  const lineH = 15
  const y0 = p.y + s * dist + (s > 0.35 ? 10 : s < -0.35 ? -(lines.length - 1) * lineH - 4 : -((lines.length - 1) * lineH) / 2 + 4)
  return (
    <text x={x} y={y0} textAnchor={anchor} className={className}>
      {lines.map((l, i) => (
        <tspan key={i} x={x} dy={i === 0 ? 0 : lineH}>
          {l}
        </tspan>
      ))}
    </text>
  )
}

export default function HypothesisMap({
  graph,
  compact = false,
  className,
}: {
  graph: HypothesisGraph
  /** Home-page version: no hypothesis names, shorter problem labels. */
  compact?: boolean
  className?: string
}) {
  const navigate = useNavigate()
  const { placed, arcs, edges } = useMemo(() => layoutMap(graph), [graph])
  const [hover, setHover] = useState<string | null>(null)

  // What lights up when a node is hovered: its edges' far ends, plus rivals.
  const lit = useMemo(() => {
    if (!hover) return null
    const s = new Set([hover])
    for (const e of edges) {
      if (e.source === hover) s.add(e.target)
      if (e.target === hover) s.add(e.source)
    }
    const n = graph.byId.get(hover)
    if (n?.type === 'phyp') {
      const aim = linked(graph, hover, 'has_hypothesis', false)[0]
      if (aim) linked(graph, aim.id, 'has_hypothesis', true).forEach((r) => s.add(r.id))
    }
    return s
  }, [hover, edges, graph])

  const dim = (id: string) => (lit && !lit.has(id) ? 0.18 : 1)
  const edgeOn = (a: string, b: string) => !lit || (lit.has(a) && lit.has(b) && (a === hover || b === hover))
  const granular = (id: string) => linked(graph, id, 'classifies', true).length
  const mech = (id: string) =>
    linked(graph, id, 'proposes', true).length + linked(graph, id, 'maps_to', true).filter((n) => n.type === 'hyp').length

  const hovered = hover ? graph.byId.get(hover) : null

  const nodeProps = (id: string) => ({
    role: 'link' as const,
    tabIndex: 0,
    'aria-label': graph.byId.get(id)?.label,
    onMouseEnter: () => setHover(id),
    onMouseLeave: () => setHover(null),
    onFocus: () => setHover(id),
    onBlur: () => setHover(null),
    onClick: () => navigate(`/hypotheses/${id}`),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        navigate(`/hypotheses/${id}`)
      }
    },
    className: 'cursor-pointer outline-none [&:focus-visible_circle:first-of-type]:stroke-foreground',
    style: { opacity: dim(id), transition: 'opacity 150ms' },
  })

  return (
    <div className={cn('relative', className)}>
      <svg
        viewBox={`${-W / 2} ${-H / 2} ${W} ${H}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label="Map of LUCID aims, their rival proposal hypotheses, and the open problems they address"
      >
        {/* guide rings */}
        {[R_PHYP, R_ORQ].map((r) => (
          <circle key={r} r={r} fill="none" className="stroke-border" strokeDasharray="2 6" />
        ))}

        {/* rival arcs: one band per aim behind its hypotheses */}
        {arcs.map(({ aim, from, to }) => (
          <path
            key={aim.id}
            d={arcPath(R_PHYP, from, to)}
            fill="none"
            stroke={TYPE_META.aim.color}
            strokeOpacity={lit && !lit.has(aim.id) ? 0.04 : 0.12}
            strokeWidth={46}
            strokeLinecap="round"
          />
        ))}

        {/* edges */}
        <g fill="none">
          {edges.map((e) => {
            const a = placed.get(e.source)!
            const b = placed.get(e.target)!
            const on = edgeOn(e.source, e.target)
            const key = `${e.source}-${e.target}-${e.type}`
            if (e.type === 'has_hypothesis')
              return <line key={key} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={TYPE_META.aim.color} strokeOpacity={on ? 0.45 : 0.05} strokeWidth={1.5} />
            if (e.type === 'stack')
              return <path key={key} d={curve(a, b, 60)} stroke={TYPE_META.orq.color} strokeOpacity={lit && on ? 0.7 : 0} strokeWidth={1.2} />
            const color = e.type === 'operationalizes' ? TYPE_META.aim.color : TYPE_META.phyp.color
            return (
              <path
                key={key}
                d={curve(a, b, e.type === 'operationalizes' ? -40 : -20)}
                stroke={color}
                strokeOpacity={on ? (lit ? 0.8 : e.type === 'operationalizes' ? 0.12 : 0.2) : 0.04}
                strokeWidth={lit && on ? 2 : 1.2}
                strokeDasharray={e.type === 'operationalizes' ? '4 4' : undefined}
              />
            )
          })}
        </g>

        {/* open problems */}
        {[...placed.values()]
          .filter((p) => p.node.type === 'orq')
          .map((p) => {
            const [code, name] = splitLabel(p.node.label)
            const shortName = name.split(/[:—]/)[0]
            const m = mech(p.node.id)
            return (
              <g key={p.node.id} {...nodeProps(p.node.id)}>
                <circle cx={p.x} cy={p.y} r={22} fill="var(--background)" stroke={TYPE_META.orq.color} strokeWidth={2} />
                <text x={p.x} y={p.y + 4.5} textAnchor="middle" className="fill-foreground text-[13px] font-semibold">
                  {code}
                </text>
                {m > 0 && (
                  <g>
                    <circle cx={p.x + 17} cy={p.y - 17} r={9} fill={TYPE_META.hyp.color} />
                    <text x={p.x + 17} y={p.y - 13.5} textAnchor="middle" className="fill-white text-[10px] font-semibold">
                      {m}
                    </text>
                  </g>
                )}
                <OutwardLabel
                  p={p}
                  dist={34}
                  lines={wrap(shortName, compact ? 20 : 26, 2)}
                  className="fill-muted-foreground text-[13px]"
                />
              </g>
            )
          })}

        {/* proposal hypotheses */}
        {[...placed.values()]
          .filter((p) => p.node.type === 'phyp')
          .map((p) => {
            const [code, name] = splitLabel(p.node.label)
            const n = granular(p.node.id)
            const badge = polar(R_PHYP - 30, p.angle)
            return (
              <g key={p.node.id} {...nodeProps(p.node.id)}>
                <circle cx={p.x} cy={p.y} r={19} fill={TYPE_META.phyp.color} />
                <text x={p.x} y={p.y + 4.5} textAnchor="middle" className="fill-white text-[12px] font-semibold">
                  {code}
                </text>
                {n > 0 && (
                  <g>
                    <rect x={badge.x - 15} y={badge.y - 9} width={30} height={18} rx={9} fill={TYPE_META.ghyp.color} />
                    <text x={badge.x} y={badge.y + 4} textAnchor="middle" className="fill-white text-[10.5px] font-semibold">
                      +{n}
                    </text>
                  </g>
                )}
                {!compact && (
                  <OutwardLabel p={p} dist={28} lines={wrap(name, 18, 2)} className="fill-foreground text-[12.5px]" />
                )}
              </g>
            )
          })}

        {/* aims */}
        {[...placed.values()]
          .filter((p) => p.node.type === 'aim')
          .map((p) => {
            const [code, name] = splitLabel(p.node.label)
            return (
              <g key={p.node.id} {...nodeProps(p.node.id)}>
                <circle cx={p.x} cy={p.y} r={44} fill={TYPE_META.aim.color} />
                <text x={p.x} y={p.y - 6} textAnchor="middle" className="fill-white text-[14px] font-bold">
                  {code}
                </text>
                {wrap(name, 13, 2).map((l, i) => (
                  <text key={i} x={p.x} y={p.y + 10 + i * 12} textAnchor="middle" className="fill-white/85 text-[10px]">
                    {l}
                  </text>
                ))}
              </g>
            )
          })}
      </svg>

      {/* hover card */}
      <div
        className={cn(
          'pointer-events-none absolute left-3 top-3 max-w-xs rounded-lg border bg-background/95 p-3 shadow-sm transition-opacity',
          hovered ? 'opacity-100' : 'opacity-0',
        )}
        aria-live="polite"
      >
        {hovered && (
          <>
            <div className="mb-1 flex items-center gap-2 text-[11px] uppercase tracking-wide text-muted-foreground">
              <span className="inline-block h-2 w-2 rounded-full" style={{ background: TYPE_META[hovered.type].color }} />
              {TYPE_META[hovered.type].name}
              {hovered.type === 'phyp' && granular(hovered.id) > 0 && ` · ${granular(hovered.id)} granular`}
            </div>
            <div className="text-sm font-medium leading-snug">{hovered.label}</div>
            {hovered.blurb && <p className="mt-1 line-clamp-4 text-xs text-muted-foreground">{hovered.blurb}</p>}
          </>
        )}
      </div>
    </div>
  )
}

export function MapLegend({ className }: { className?: string }) {
  const item = (color: string, label: string, shape: 'dot' | 'ring' | 'pill' | 'line' | 'dash') => (
    <span className="flex items-center gap-1.5">
      {shape === 'dot' && <span className="h-3 w-3 rounded-full" style={{ background: color }} />}
      {shape === 'ring' && <span className="h-3 w-3 rounded-full border-2" style={{ borderColor: color }} />}
      {shape === 'pill' && <span className="h-3 w-5 rounded-full" style={{ background: color }} />}
      {shape === 'line' && <span className="h-0.5 w-5" style={{ background: color }} />}
      {shape === 'dash' && <span className="w-5 border-t-2 border-dashed" style={{ borderColor: color }} />}
      {label}
    </span>
  )
  return (
    <div className={cn('flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground', className)}>
      {item(TYPE_META.aim.color, 'Aim', 'dot')}
      {item(TYPE_META.phyp.color, 'Proposal hypothesis (rivals share an arc)', 'dot')}
      {item(TYPE_META.orq.color, 'Open problem', 'ring')}
      {item(TYPE_META.ghyp.color, 'Granular hypotheses', 'pill')}
      {item(TYPE_META.hyp.color, 'Mechanistic hypotheses', 'dot')}
      {item(TYPE_META.phyp.color, 'maps to', 'line')}
      {item(TYPE_META.aim.color, 'operationalizes', 'dash')}
    </div>
  )
}

