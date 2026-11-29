import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  cellPaintingImageUrl,
  fetchCellPaintingNucleus,
  fetchCellPaintingQueue,
  fetchCellPaintingSummary,
  putCellPaintingAnnotation,
  type CellPaintingLabel,
  type CellPaintingNucleus,
  type CellPaintingQueue,
  type CellPaintingSummary,
} from '@/lib/api'

type Status = CellPaintingLabel | 'unlabeled' | 'any'

const DILUTIONS: { value: string; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: '1:50', label: '1:50' },
  { value: '1:100', label: '1:100' },
  { value: '1:500', label: '1:500' },
]

const COMPOUNDS: { value: string; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'DMSO', label: 'DMSO' },
  { value: 'etoposide', label: 'Etoposide' },
]

const STATUSES: { value: Status; label: string }[] = [
  { value: 'unlabeled', label: 'Unlabeled' },
  { value: 'pan-nuclear', label: 'Pan-nuclear' },
  { value: 'punctate', label: 'Punctate' },
  { value: 'unsure', label: 'Unsure' },
  { value: 'any', label: 'Any' },
]

const selectClass =
  'h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

function labelLeavesFilter(status: Status, label: CellPaintingLabel): boolean {
  if (status === 'any') return false
  if (status === 'unlabeled') return true
  return status !== label
}

function formatConcentration(value: number): string {
  return String(value)
}

export default function CellPaintingClassifyPage() {
  const [dilution, setDilution] = useState('all')
  const [compound, setCompound] = useState('all')
  const [status, setStatus] = useState<Status>('unlabeled')
  const [minH2axText, setMinH2axText] = useState('')
  const [minH2ax, setMinH2ax] = useState<number | null>(null)
  const [summary, setSummary] = useState<CellPaintingSummary | null>(null)
  const [counts, setCounts] = useState({ labeled: 0, unlabeled: 0, total: 0 })
  const [trail, setTrail] = useState<string[]>([])
  const [pos, setPos] = useState(0)
  const [exhausted, setExhausted] = useState(false)
  const [nucleus, setNucleus] = useState<CellPaintingNucleus | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [imageMissing, setImageMissing] = useState(false)

  const trailRef = useRef<string[]>([])
  const posRef = useRef(0)
  const nextOffset = useRef(0)
  const removed = useRef<Set<string>>(new Set())
  const generation = useRef(0)
  const busy = useRef(false)
  const actions = useRef({
    choose: (_label: CellPaintingLabel) => {},
    goNext: () => {},
    goPrevious: () => {},
  })

  const visibleId = exhausted ? null : trail[pos] ?? null

  function commitTrail(nextTrail: string[], nextPos: number) {
    trailRef.current = nextTrail
    posRef.current = nextPos
    setTrail(nextTrail)
    setPos(nextPos)
  }

  function queueParams(offset: number) {
    return {
      dilution,
      compound,
      status,
      offset,
      limit: 1,
      ...(minH2ax == null ? {} : { minH2ax }),
    }
  }

  function applyMinH2ax(text: string) {
    const trimmed = text.trim()
    if (!trimmed) {
      setMinH2axText('')
      setMinH2ax(null)
      return
    }
    const value = Number(trimmed)
    if (!Number.isFinite(value) || value < 0) {
      setMinH2axText(minH2ax == null ? '' : String(minH2ax))
      return
    }
    setMinH2axText(String(value))
    setMinH2ax(value)
  }

  function applyCounts(queue: CellPaintingQueue) {
    setCounts({
      labeled: queue.labeled,
      unlabeled: queue.unlabeled,
      total: queue.total,
    })
  }

  function noteRemoval(id: string) {
    if (removed.current.has(id)) return
    removed.current.add(id)
    nextOffset.current = Math.max(0, nextOffset.current - 1)
  }

  async function pullNew(gen: number) {
    for (let step = 0; step < 8; step++) {
      const queue = await fetchCellPaintingQueue(queueParams(nextOffset.current))
      if (gen !== generation.current) return
      applyCounts(queue)
      const id = queue.cell_ids[0]
      if (!id) {
        setExhausted(true)
        return
      }
      if (trailRef.current.includes(id)) {
        nextOffset.current += 1
        continue
      }
      nextOffset.current += 1
      const nextTrail = [...trailRef.current, id]
      commitTrail(nextTrail, nextTrail.length - 1)
      setExhausted(false)
      return
    }
    if (gen === generation.current) setExhausted(true)
  }

  async function refreshCounts(gen: number) {
    const queue = await fetchCellPaintingQueue(queueParams(0))
    if (gen !== generation.current) return
    applyCounts(queue)
  }

  function reloadSummary(gen: number) {
    fetchCellPaintingSummary()
      .then((data) => {
        if (gen === generation.current) setSummary(data)
      })
      .catch(() => {})
  }

  async function choose(label: CellPaintingLabel) {
    if (busy.current || exhausted) return
    const id = trailRef.current[posRef.current]
    if (!id) return
    const gen = generation.current
    busy.current = true
    setPending(true)
    setError(null)
    try {
      await putCellPaintingAnnotation(id, label)
      if (gen !== generation.current) return
      reloadSummary(gen)
      const atEnd = posRef.current >= trailRef.current.length - 1
      if (labelLeavesFilter(status, label)) noteRemoval(id)
      if (!atEnd) {
        commitTrail(trailRef.current, posRef.current + 1)
        await refreshCounts(gen)
        return
      }
      await pullNew(gen)
    } catch (err: unknown) {
      if (gen === generation.current) {
        setError(err instanceof Error ? err.message : 'Could not save the label')
      }
    } finally {
      busy.current = false
      if (gen === generation.current) setPending(false)
    }
  }

  function goNext() {
    if (busy.current || exhausted) return
    if (posRef.current < trailRef.current.length - 1) {
      commitTrail(trailRef.current, posRef.current + 1)
      return
    }
    const gen = generation.current
    busy.current = true
    setPending(true)
    setError(null)
    pullNew(gen)
      .catch((err: unknown) => {
        if (gen === generation.current) {
          setError(err instanceof Error ? err.message : 'Could not load the next nucleus')
        }
      })
      .finally(() => {
        busy.current = false
        if (gen === generation.current) setPending(false)
      })
  }

  function goPrevious() {
    if (busy.current) return
    if (exhausted) {
      setExhausted(false)
      return
    }
    if (posRef.current <= 0) return
    commitTrail(trailRef.current, posRef.current - 1)
  }

  actions.current = { choose, goNext, goPrevious }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target
      if (target instanceof HTMLElement) {
        if (target.closest('input, textarea, select, [contenteditable="true"]')) return
      }
      const key = event.key.toLowerCase()
      const run = actions.current
      if (key === '1' || key === 'p') {
        event.preventDefault()
        void run.choose('pan-nuclear')
      } else if (key === '2' || key === 'u') {
        event.preventDefault()
        void run.choose('punctate')
      } else if (key === '3' || key === 's') {
        event.preventDefault()
        void run.choose('unsure')
      } else if (key === 'arrowright') {
        event.preventDefault()
        run.goNext()
      } else if (key === 'arrowleft') {
        event.preventDefault()
        run.goPrevious()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    let active = true
    const gen = ++generation.current
    removed.current = new Set()
    nextOffset.current = 0
    commitTrail([], 0)
    setExhausted(false)
    setError(null)
    setLoading(true)
    fetchCellPaintingQueue(queueParams(0))
      .then((queue) => {
        if (!active || gen !== generation.current) return
        applyCounts(queue)
        const id = queue.cell_ids[0]
        if (!id) {
          setExhausted(true)
          return
        }
        nextOffset.current = 1
        commitTrail([id], 0)
        setExhausted(false)
      })
      .catch((err: unknown) => {
        if (!active || gen !== generation.current) return
        setError(err instanceof Error ? err.message : 'Could not load the queue')
      })
      .finally(() => {
        if (active && gen === generation.current) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [dilution, compound, status, minH2ax])

  useEffect(() => {
    let active = true
    fetchCellPaintingSummary()
      .then((data) => {
        if (active) setSummary(data)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    setImageMissing(false)
    if (!visibleId) {
      setNucleus(null)
      return
    }
    let active = true
    const id = visibleId
    fetchCellPaintingNucleus(id)
      .then((data) => {
        if (active) setNucleus(data)
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Could not load this nucleus')
      })
    return () => {
      active = false
    }
  }, [visibleId])

  const cohortLabeled = summary ? summary.total - summary.unlabeled : 0
  const filterTotal = counts.labeled + counts.unlabeled
  const canLabel = Boolean(visibleId) && !pending && !loading
  const canPrevious = !pending && !loading && (exhausted || pos > 0)
  const canNext = !pending && !loading && !exhausted && visibleId !== null
  const caption = nucleus
    ? `Plate ${nucleus.plate} · Well ${nucleus.well_name} · Dilution ${nucleus.dilution} · ${nucleus.compound} · Concentration ${formatConcentration(nucleus.concentration)}`
    : ''

  function labelButton(label: CellPaintingLabel, text: string) {
    const selected = nucleus?.cell_id === visibleId && nucleus?.label === label
    return (
      <Button
        type="button"
        size="lg"
        variant={selected ? 'default' : 'outline'}
        aria-pressed={selected}
        disabled={!canLabel}
        onClick={() => void choose(label)}
      >
        {text}
      </Button>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="max-w-[88rem] mx-auto px-4 py-3 flex items-center gap-4">
          <Link
            to="/cellpainting"
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Cell Painting
          </Link>
          <h1 className="text-xl font-semibold">53BP1 Classification</h1>
          {summary && (
            <span className="ml-auto text-sm text-muted-foreground">
              Cohort: {cohortLabeled.toLocaleString()} / {summary.total.toLocaleString()} labeled
            </span>
          )}
        </div>
      </div>

      <div className="max-w-[88rem] mx-auto px-4 py-6 space-y-6">
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Dilution
            <select
              className={selectClass}
              value={dilution}
              onChange={(event) => setDilution(event.target.value)}
            >
              {DILUTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Compound
            <select
              className={selectClass}
              value={compound}
              onChange={(event) => setCompound(event.target.value)}
            >
              {COMPOUNDS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Status
            <select
              className={selectClass}
              value={status}
              onChange={(event) => setStatus(event.target.value as Status)}
            >
              {STATUSES.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            H2AX ≥
            <span className="flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                step="0.5"
                inputMode="decimal"
                placeholder="any"
                aria-label="Minimum H2AX intensity, times background"
                className={`${selectClass} w-24`}
                value={minH2axText}
                onChange={(event) => setMinH2axText(event.target.value)}
                onBlur={() => applyMinH2ax(minH2axText)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  applyMinH2ax(minH2axText)
                  event.currentTarget.blur()
                }}
              />
              <span>× background</span>
            </span>
          </label>
        </div>

        {!loading && (
          <p className="text-sm text-muted-foreground">
            {counts.labeled.toLocaleString()} labeled / {filterTotal.toLocaleString()}
            {' · '}
            {counts.unlabeled.toLocaleString()} unlabeled
            {minH2ax != null && ` · H2AX ≥ ${minH2ax}× background`}
          </p>
        )}

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30 p-4">
            <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
          </div>
        )}

        {loading && !visibleId && (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            <span className="ml-3 text-muted-foreground">Loading nuclei...</span>
          </div>
        )}

        {!loading && !visibleId && trail.length === 0 && (
          <p className="text-sm text-muted-foreground">No nuclei match this filter.</p>
        )}

        {!loading && !visibleId && trail.length > 0 && (
          <p className="text-sm text-muted-foreground">No more nuclei in this filter.</p>
        )}

        {visibleId && imageMissing && (
          <p className="text-sm text-muted-foreground">No image for this nucleus.</p>
        )}

        {visibleId && !imageMissing && (
          <div className="mx-auto grid max-w-3xl gap-4 sm:grid-cols-2">
            <figure className="rounded-lg border bg-card p-3">
              <figcaption className="mb-2 text-sm font-medium">H2AX</figcaption>
              <img
                src={cellPaintingImageUrl(visibleId, 'h2ax')}
                alt="H2AX"
                className="w-full h-auto bg-black [image-rendering:pixelated]"
                onError={() => setImageMissing(true)}
              />
            </figure>
            <figure className="rounded-lg border bg-card p-3">
              <figcaption className="mb-2 text-sm font-medium">53BP1</figcaption>
              <img
                src={cellPaintingImageUrl(visibleId, '53bp1')}
                alt="53BP1"
                className="w-full h-auto bg-black [image-rendering:pixelated]"
                onError={() => setImageMissing(true)}
              />
            </figure>
          </div>
        )}

        {visibleId && caption && (
          <p className="text-center text-sm text-muted-foreground">{caption}</p>
        )}

        {visibleId && (
          <p className="text-center text-sm">
            {nucleus?.cell_id === visibleId && nucleus.label
              ? `Saved call: ${STATUSES.find((option) => option.value === nucleus.label)?.label ?? nucleus.label}`
              : 'Unlabeled'}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button type="button" size="lg" variant="outline" disabled={!canPrevious} onClick={goPrevious}>
            Previous
          </Button>
          {labelButton('pan-nuclear', 'Pan-nuclear')}
          {labelButton('punctate', 'Punctate')}
          {labelButton('unsure', 'Unsure')}
          <Button type="button" size="lg" variant="outline" disabled={!canNext} onClick={goNext}>
            Next
          </Button>
        </div>

        <p className="text-center text-xs text-muted-foreground">
          1 or p pan-nuclear · 2 or u punctate · 3 or s unsure · left and right arrows move
        </p>
      </div>
    </div>
  )
}
