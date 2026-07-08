import { motion, useReducedMotion } from 'motion/react'

import type { HighlightSpan } from '@/lib/api'

interface Props {
  text: string
  spans: HighlightSpan[]
}

const HL = 'rgba(253, 224, 71, 0.9)' // yellow-300

// Renders chunk text, revealing the agent's (merged, sorted) offset spans with a
// motion highlighter effect: the marker color fades/settles in with a slight rise,
// staggered when a card has several highlights.
export function HighlightedText({ text, spans }: Props) {
  const reduce = useReducedMotion()

  if (!spans || spans.length === 0) {
    return <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">{text}</p>
  }

  const nodes: React.ReactNode[] = []
  let cursor = 0
  spans.forEach((s, i) => {
    const start = Math.max(0, Math.min(s.start, text.length))
    const end = Math.max(start, Math.min(s.end, text.length))
    if (start > cursor) nodes.push(<span key={`t${i}`}>{text.slice(cursor, start)}</span>)
    nodes.push(
      <motion.mark
        key={`m${i}`}
        // padding for breathing room + equal negative margin so the highlight adds no
        // layout width (no reflow when spans arrive). box-decoration-break keeps it
        // clean across line wraps.
        className="rounded text-foreground [padding-inline:0.15em] [margin-inline:-0.15em] [-webkit-box-decoration-break:clone] [box-decoration-break:clone]"
        initial={reduce ? false : { backgroundColor: 'rgba(253, 224, 71, 0)', y: 1 }}
        animate={{ backgroundColor: HL, y: 0 }}
        transition={
          reduce ? { duration: 0 } : { duration: 0.45, ease: [0.22, 1, 0.36, 1], delay: i * 0.1 }
        }
      >
        {text.slice(start, end)}
      </motion.mark>,
    )
    cursor = end
  })
  if (cursor < text.length) nodes.push(<span key="end">{text.slice(cursor)}</span>)

  return <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">{nodes}</p>
}
