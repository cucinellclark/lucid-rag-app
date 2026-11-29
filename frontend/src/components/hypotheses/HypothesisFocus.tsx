/** Ego-network view: one node in the centre, its neighbours grouped by relation
in sectors around it. Clicking a neighbour re-centres on it; nodes that stay on
screen glide to their new place, so the move reads as walking the network.
Positions come from a short d3-force run seeded on each group's sector. */

import { useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { forceCollide, forceRadial, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force'
import {
  TYPE_META,
  groupsFor,
  shortCode,
  splitLabel,
  type Group,
  type HNode,
  type HypothesisGraph,
} from '@/lib/hypotheses'

const W = 960
const H = 680
const LABEL_LIMIT = 10 // groups larger than this show dots, with names on hover
const SHOW_LIMIT = 36 // groups larger than this show a "+N more" node

interface Pos {
  node: HNode
  x: number
  y: number
  group: Group | null
  more?: number
}

interface SimNode extends SimulationNodeDatum {
  id: string
  r: number
  ring: number
  tx: number
  ty: number
}

function layout(focus: HNode, groups: Group[]) {
  // Sector widths grow with the square root of group size, so one large group
  // cannot squeeze the others to nothing.
  const weights = groups.map((gr) => Math.sqrt(Math.min(gr.nodes.length, SHOW_LIMIT)) + 0.6)
  const total = weights.reduce((a, b) => a + b, 0)
  let cursor = -Math.PI / 2 - (weights[0] / total) * Math.PI
  const sectors = groups.map((gr, i) => {
    const span = (weights[i] / total) * 2 * Math.PI
    const s = { group: gr, from: cursor, to: cursor + span, mid: cursor + span / 2 }
    cursor += span
    return s
  })

  const sim: SimNode[] = []
  const meta = new Map<string, { node: HNode; group: Group; more?: number }>()
  for (const s of sectors) {
    const shown = s.group.nodes.slice(0, SHOW_LIMIT)
    const big = s.group.nodes.length > LABEL_LIMIT
    const ring = big ? 255 : s.group.nodes.length > 5 ? 230 : 210
    const span = s.to - s.from
    shown.forEach((node, i) => {
      const a = s.from + span * ((i + 0.5) / shown.length)
      const r = big ? 9 : 20
      const id = `${s.group.key}:${node.id}`
      sim.push({ id, r: big ? r + 4 : 58, ring, tx: ring * Math.cos(a), ty: ring * Math.sin(a), x: ring * Math.cos(a), y: ring * Math.sin(a) })
      meta.set(id, { node, group: s.group })
    })
    const extra = s.group.nodes.length - shown.length
    if (extra > 0) {
      const id = `${s.group.key}:__more`
      const a = s.mid
      sim.push({ id, r: 26, ring: ring + 70, tx: (ring + 70) * Math.cos(a), ty: (ring + 70) * Math.sin(a), x: (ring + 70) * Math.cos(a), y: (ring + 70) * Math.sin(a) })
      meta.set(id, { node: { ...s.group.nodes[0], id: `${s.group.key}:__more`, label: `+${extra} more` }, group: s.group, more: extra })
    }
  }

  const simulation = forceSimulation<SimNode>(sim)
    .force('radial', forceRadial<SimNode>((d) => d.ring, 0, 0).strength(0.5))
    .force('x', forceX<SimNode>((d) => d.tx).strength(0.25))
    .force('y', forceY<SimNode>((d) => d.ty).strength(0.25))
    .force('collide', forceCollide<SimNode>((d) => d.r).strength(0.9))
    .stop()
  for (let i = 0; i < 220; i++) simulation.tick()

  const positions: Pos[] = [{ node: focus, x: 0, y: 0, group: null }]
  for (const d of sim) {
    const m = meta.get(d.id)!
    positions.push({ node: m.node, x: d.x ?? 0, y: d.y ?? 0, group: m.group, more: m.more })
  }
  // Clamp inside the canvas.
  for (const p of positions) {
    p.x = Math.max(-W / 2 + 70, Math.min(W / 2 - 70, p.x))
    p.y = Math.max(-H / 2 + 30, Math.min(H / 2 - 30, p.y))
  }
  return { positions, sectors }
}

function wrap(text: string, width: number, maxLines: number): string[] {
  const lines: string[] = []
  let cur = ''
  for (const w of text.split(/\s+/)) {
    if (cur && (cur + ' ' + w).length > width) {
      lines.push(cur)
      cur = w
    } else cur = cur ? cur + ' ' + w : w
  }
  if (cur) lines.push(cur)
  if (lines.length > maxLines) {
    lines.length = maxLines
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, width - 1).trimEnd() + '…'
  }
  return lines
}


const spring = { type: 'spring' as const, stiffness: 120, damping: 20, mass: 0.8 }

export default function HypothesisFocus({
  graph,
  focusId,
  onSelect,
  onMore,
}: {
  graph: HypothesisGraph
  focusId: string
  onSelect: (id: string) => void
  /** Clicked the "+N more" node of a group. */
  onMore?: (groupKey: string) => void
}) {
  const focus = graph.byId.get(focusId)!
  const groups = useMemo(() => groupsFor(graph, focusId), [graph, focusId])
  const { positions, sectors } = useMemo(() => layout(focus, groups), [focus, groups])
  const [hover, setHover] = useState<string | null>(null)
  const hovered = positions.find((p) => p.node.id === hover && !p.more)

  return (
    <div className="relative">
      <svg viewBox={`${-W / 2} ${-H / 2} ${W} ${H}`} className="h-auto w-full select-none" role="img" aria-label={`Neighbourhood of ${focus.label}`}>
        {/* sector labels */}
        {sectors.map((s) => {
          // With an odd count a node sits on the sector's midline; nudge the
          // title into the gap beside it.
          const n = Math.min(s.group.nodes.length, SHOW_LIMIT)
          const span = s.to - s.from
          const a = n % 2 === 1 && n <= LABEL_LIMIT ? s.mid + span / (2 * n) * (n === 1 ? 0.5 : 1) : s.mid
          const r = 128
          const c = Math.cos(a)
          const x = r * c
          const y = r * Math.sin(a) + 4
          return (
            <text
              key={s.group.key}
              x={x}
              y={y}
              textAnchor={c > 0.3 ? 'start' : c < -0.3 ? 'end' : 'middle'}
              stroke="var(--background)"
              strokeWidth={4}
              paintOrder="stroke"
              className="fill-muted-foreground text-[11px] uppercase tracking-wider"
            >
              {s.group.label} · {s.group.nodes.length}
            </text>
          )
        })}

        {/* edges from the centre */}
        <AnimatePresence initial={false}>
          {positions.slice(1).map((p) => (
            <motion.line
              key={`e:${p.group?.key}:${p.node.id}`}
              x1={0}
              y1={0}
              initial={{ x2: 0, y2: 0, opacity: 0 }}
              animate={{ x2: p.x, y2: p.y, opacity: hover && hover !== p.node.id ? 0.15 : p.group?.implied ? 0.5 : 0.6 }}
              exit={{ opacity: 0 }}
              transition={spring}
              stroke={TYPE_META[p.node.type].color}
              strokeWidth={hover === p.node.id ? 2.5 : 1.3}
              strokeDasharray={p.group?.implied || p.more ? '5 5' : undefined}
            />
          ))}
        </AnimatePresence>

        {/* nodes */}
        <AnimatePresence initial={false}>
          {positions.map((p) => {
            const isFocus = p.group === null
            const color = TYPE_META[p.node.type].color
            const small = !isFocus && !p.more && (p.group?.nodes.length ?? 0) > LABEL_LIMIT
            const r = isFocus ? 56 : p.more ? 24 : small ? 8 : 22
            const [code, name] = splitLabel(p.node.label)
            const label = p.node.type === 'ghyp' ? p.node.label : p.node.type === 'orq' ? name.split(/[:—]/)[0] : name
            const ang = Math.atan2(p.y, p.x)
            const side = Math.abs(Math.cos(ang)) >= 0.45
            const right = p.x >= 0
            return (
              <motion.g
                key={p.node.id}
                initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
                animate={{ x: p.x, y: p.y, opacity: hover && hover !== p.node.id && !isFocus ? 0.45 : 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.4 }}
                transition={spring}
                className={isFocus ? undefined : 'cursor-pointer outline-none'}
                role={isFocus ? undefined : 'link'}
                tabIndex={isFocus ? undefined : 0}
                aria-label={isFocus ? undefined : p.more ? `${p.more} more ${p.group?.label}` : p.node.label}
                onMouseEnter={() => !isFocus && setHover(p.node.id)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => !isFocus && setHover(p.node.id)}
                onBlur={() => setHover(null)}
                onClick={() => {
                  if (isFocus) return
                  setHover(null)
                  if (p.more) onMore?.(p.group!.key)
                  else onSelect(p.node.id)
                }}
                onKeyDown={(e: React.KeyboardEvent) => {
                  if (isFocus || (e.key !== 'Enter' && e.key !== ' ')) return
                  e.preventDefault()
                  if (p.more) onMore?.(p.group!.key)
                  else onSelect(p.node.id)
                }}
              >
                {isFocus && <circle r={r + 10} fill={color} opacity={0.12} />}
                <circle
                  r={r}
                  fill={p.more ? 'var(--background)' : p.node.type === 'orq' ? 'var(--background)' : color}
                  stroke={color}
                  strokeWidth={p.node.type === 'orq' || p.more ? 2.5 : 0}
                  strokeDasharray={p.more ? '4 3' : undefined}
                />
                {p.more ? (
                  <text y={4} textAnchor="middle" className="text-[11px] font-semibold" fill={color}>
                    +{p.more}
                  </text>
                ) : isFocus ? (
                  <>
                    <text y={code ? -4 : 4} textAnchor="middle" className={p.node.type === 'orq' ? 'fill-foreground text-[18px] font-bold' : 'fill-white text-[18px] font-bold'}>
                      {code ?? shortCode(p.node)}
                    </text>
                    {code && (
                      <text y={14} textAnchor="middle" className={p.node.type === 'orq' ? 'fill-muted-foreground text-[10px]' : 'fill-white/80 text-[10px]'}>
                        {TYPE_META[p.node.type].name}
                      </text>
                    )}
                  </>
                ) : !small ? (
                  <>
                    <text y={4} textAnchor="middle" className={p.node.type === 'orq' ? 'fill-foreground text-[11px] font-semibold' : 'fill-white text-[11px] font-semibold'}>
                      {code ? code.replace(/^Aim\s+/, 'A') : p.node.type === 'hyp' ? 'M' : 'G'}
                    </text>
                    {side ? (
                      <text textAnchor={right ? 'start' : 'end'} className="fill-foreground text-[12px]">
                        {wrap(label, 28, 2).map((l, i, arr) => (
                          <tspan key={i} x={right ? r + 6 : -(r + 6)} y={4 + (i - (arr.length - 1) / 2) * 14}>
                            {l}
                          </tspan>
                        ))}
                      </text>
                    ) : (
                      <text textAnchor="middle" className="fill-foreground text-[12px]">
                        {wrap(label, 18, 2).map((l, i, arr) => (
                          <tspan key={i} x={0} y={p.y < 0 ? -(r + 8) - (arr.length - 1 - i) * 14 : r + 16 + i * 14}>
                            {l}
                          </tspan>
                        ))}
                      </text>
                    )}
                  </>
                ) : null}
              </motion.g>
            )
          })}
        </AnimatePresence>
      </svg>

      <div
        className={`pointer-events-none absolute left-3 top-3 max-w-xs rounded-lg border bg-background/95 p-3 shadow-sm transition-opacity ${hovered ? 'opacity-100' : 'opacity-0'}`}
        aria-live="polite"
      >
        {hovered && (
          <>
            <div className="mb-1 flex items-center gap-2 text-[11px] uppercase tracking-wide text-muted-foreground">
              <span className="inline-block h-2 w-2 rounded-full" style={{ background: TYPE_META[hovered.node.type].color }} />
              {hovered.group?.label ?? TYPE_META[hovered.node.type].name}
              {hovered.node.confidence && ` · ${hovered.node.confidence} confidence`}
            </div>
            <div className="text-sm font-medium leading-snug">{hovered.node.label}</div>
            {(hovered.node.blurb || hovered.node.rationale) && (
              <p className="mt-1 line-clamp-4 text-xs text-muted-foreground">{hovered.node.blurb || hovered.node.rationale}</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
