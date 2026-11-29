/** The hypothesis network: aims, proposal hypotheses, mechanistic and granular
hypotheses, and open problems. Built by scripts/build_hypotheses.py from the
open-problems graph into public/hypotheses.json; do not edit that file. */

import { useEffect, useState } from 'react'
import { EXPERIMENTS, type Experiment } from '@/experiments/registry'
import pinsJson from '@/experiments/hypothesis-pins.json'

export type NodeType = 'aim' | 'phyp' | 'hyp' | 'ghyp' | 'orq'
export type EdgeType =
  | 'has_hypothesis'
  | 'maps_to'
  | 'classifies'
  | 'operationalizes'
  | 'proposes'
  | 'stack'
  | 'meta'

export interface HNode {
  id: string
  type: NodeType
  label: string
  tag: string | null
  layer: string | null
  link: string | null
  blurb?: string
  detail?: string[]
  confidence?: 'low' | 'medium' | 'high' | null
  rationale?: string | null
  occurrences?: number | null
}

export interface HEdge {
  source: string
  target: string
  type: EdgeType
  label: string | null
}

export interface HypothesisGraph {
  nodes: HNode[]
  edges: HEdge[]
  byId: Map<string, HNode>
  /** Every edge touching a node, in either direction. */
  adj: Map<string, { edge: HEdge; other: string; out: boolean }[]>
}

/** Colours match the /graph page so the two views read as one system. */
export const TYPE_META: Record<NodeType, { name: string; plural: string; color: string }> = {
  aim: { name: 'Aim', plural: 'Aims', color: '#4a3aa7' },
  phyp: { name: 'Proposal hypothesis', plural: 'Proposal hypotheses', color: '#e34948' },
  hyp: { name: 'Mechanistic hypothesis', plural: 'Mechanistic hypotheses', color: '#eb6834' },
  ghyp: { name: 'Granular hypothesis', plural: 'Granular hypotheses', color: '#008fa8' },
  orq: { name: 'Open problem', plural: 'Open problems', color: '#2a78d6' },
}

let cache: Promise<HypothesisGraph> | null = null

export function loadHypothesisGraph(): Promise<HypothesisGraph> {
  if (!cache) {
    cache = fetch('/hypotheses.json')
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to load hypotheses (${res.status})`)
        return res.json() as Promise<{ nodes: HNode[]; edges: HEdge[] }>
      })
      .then(({ nodes, edges }) => {
        const byId = new Map(nodes.map((n) => [n.id, n]))
        const adj = new Map<string, { edge: HEdge; other: string; out: boolean }[]>(
          nodes.map((n) => [n.id, []]),
        )
        for (const e of edges) {
          adj.get(e.source)?.push({ edge: e, other: e.target, out: true })
          adj.get(e.target)?.push({ edge: e, other: e.source, out: false })
        }
        return { nodes, edges, byId, adj }
      })
      .catch((err) => {
        cache = null
        throw err
      })
  }
  return cache
}

export function useHypothesisGraph(): { graph: HypothesisGraph | null; error: string | null } {
  const [graph, setGraph] = useState<HypothesisGraph | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    loadHypothesisGraph().then(
      (g) => live && setGraph(g),
      (e: Error) => live && setError(e.message),
    )
    return () => {
      live = false
    }
  }, [])
  return { graph, error }
}

/** "H1b · Overdispersion / pre-existing heterogeneity" -> ["H1b", "Overdispersion / …"]. */
export function splitLabel(label: string): [string | null, string] {
  const i = label.indexOf(' · ')
  return i > 0 ? [label.slice(0, i), label.slice(i + 3)] : [null, label]
}

export function shortCode(n: HNode): string {
  const [code] = splitLabel(n.label)
  if (code) return code.replace(/^Aim\s+/, 'A')
  return n.id.toUpperCase().slice(0, 4)
}

export function ofType(g: HypothesisGraph, type: NodeType): HNode[] {
  return g.nodes.filter((n) => n.type === type)
}

/** Neighbours of `id` reached by edges of `type`, in the given direction. */
export function linked(g: HypothesisGraph, id: string, type: EdgeType, out: boolean): HNode[] {
  return (g.adj.get(id) ?? [])
    .filter((r) => r.edge.type === type && r.out === out)
    .map((r) => g.byId.get(r.other)!)
}

export function aimOf(g: HypothesisGraph, phypId: string): HNode | null {
  return linked(g, phypId, 'has_hypothesis', false)[0] ?? null
}

/** The other proposal hypotheses under the same aim. */
export function rivalsOf(g: HypothesisGraph, phypId: string): HNode[] {
  const aim = aimOf(g, phypId)
  if (!aim) return []
  return linked(g, aim.id, 'has_hypothesis', true).filter((n) => n.id !== phypId)
}

/** Decisive test and pruning rule, pulled out of a proposal hypothesis's detail. */
export function testsOf(n: HNode): { decisive: string | null; pruned: string | null; rest: string[] } {
  let decisive: string | null = null
  let pruned: string | null = null
  const rest: string[] = []
  for (const d of n.detail ?? []) {
    const m = d.match(/^(Decisive test|Pruned if)\s*:\s*(.*)$/i)
    if (m && /^decisive/i.test(m[1])) decisive = m[2]
    else if (m) pruned = m[2]
    else rest.push(d)
  }
  return { decisive, pruned, rest }
}

// ---------- neighbourhoods ----------

export interface Group {
  key: string
  label: string
  nodes: HNode[]
  /** Rivals and siblings are not edges in the data; drawn dashed. */
  implied?: boolean
}

/** The neighbour groups shown around a focused node, in display order. */
export function groupsFor(g: HypothesisGraph, id: string): Group[] {
  const n = g.byId.get(id)
  if (!n) return []
  const groups: Group[] = []
  const add = (key: string, label: string, nodes: HNode[], implied = false) => {
    if (nodes.length) groups.push({ key, label, nodes, implied })
  }
  switch (n.type) {
    case 'aim':
      add('phyp', 'Rival hypotheses', linked(g, id, 'has_hypothesis', true))
      add('orq', 'Operationalizes', linked(g, id, 'operationalizes', true))
      break
    case 'phyp': {
      const aim = aimOf(g, id)
      add('aim', 'Aim', aim ? [aim] : [])
      add('rivals', 'Rivals', rivalsOf(g, id), true)
      add('maps', 'Maps to', linked(g, id, 'maps_to', true))
      add('ghyp', 'Granular hypotheses', linked(g, id, 'classifies', true))
      break
    }
    case 'orq':
      add('aim', 'Aims', linked(g, id, 'operationalizes', false))
      add('phyp', 'Proposal hypotheses', linked(g, id, 'maps_to', false))
      add('hyp', 'Mechanistic hypotheses', linked(g, id, 'proposes', true))
      add(
        'related',
        'Related problems',
        [...linked(g, id, 'stack', true), ...linked(g, id, 'stack', false), ...linked(g, id, 'meta', true), ...linked(g, id, 'meta', false)].filter(
          (x, i, arr) => arr.findIndex((y) => y.id === x.id) === i,
        ),
      )
      break
    case 'hyp':
      add('orq', 'Proposed by', linked(g, id, 'proposes', false))
      add('phyp', 'Proposal hypotheses', linked(g, id, 'maps_to', false))
      break
    case 'ghyp': {
      const parents = linked(g, id, 'classifies', false)
      add('phyp', 'Classified under', parents)
      if (parents[0]) {
        add(
          'siblings',
          'Same classification',
          linked(g, parents[0].id, 'classifies', true).filter((x) => x.id !== id),
          true,
        )
      }
      break
    }
  }
  return groups
}

// ---------- curated evidence ----------

export interface ChartPin {
  hypothesis: string
  kind: 'gene' | 'pathway'
  /** Gene symbol for kind "gene". */
  gene?: string
  /** Pathway term and library for kind "pathway". */
  term?: string
  library?: string
  /** Restrict to these expression dataset ids; all studies if omitted. */
  datasets?: string[]
  /** One line on why this chart is pinned. */
  note?: string
}

export const CHART_PINS = pinsJson as ChartPin[]

export function experimentsFor(id: string): Experiment[] {
  return EXPERIMENTS.filter((e) => e.hypotheses?.includes(id))
}

export function pinsFor(id: string): ChartPin[] {
  return CHART_PINS.filter((p) => p.hypothesis === id)
}

export function evidenceCount(id: string): number {
  return experimentsFor(id).length + pinsFor(id).length
}
