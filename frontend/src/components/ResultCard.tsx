import { ExternalLink } from 'lucide-react'

import type { HighlightSpan, PaperHit } from '@/lib/api'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { HighlightedText } from '@/components/HighlightedText'

interface Props {
  hit: PaperHit
  // Maps each chunk id to its highlight spans; a value of null (or missing) means
  // highlighting for that passage is still in progress.
  spansByChunk: Record<string, HighlightSpan[] | null>
}

export function ResultCard({ hit, spansByChunk }: Props) {
  return (
    <Card className="transition-shadow hover:shadow-md">
      <CardHeader>
        <CardTitle className="text-base leading-snug">{hit.title || 'Untitled'}</CardTitle>
        {hit.authors && (
          <CardDescription className="line-clamp-2">{hit.authors}</CardDescription>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {hit.year && <span>{hit.year}</span>}
          {hit.doi_url && (
            <a
              href={hit.doi_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              {hit.doi || 'View source'}
              <ExternalLink className="size-3" />
            </a>
          )}
          {hit.chunks.length > 1 && (
            <span className="ml-auto">
              {hit.chunks.length} passages
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {hit.chunks.map((chunk) => {
          const spans = spansByChunk[chunk.id] ?? null // null = highlighting in progress
          return (
            <div key={chunk.id} className="relative rounded-md border bg-muted/30 p-3">
              {/* Per-passage highlighting indicator, positioned so it never shifts layout. */}
              {spans === null && (
                <Spinner className="absolute right-3 top-3 size-4 text-muted-foreground" />
              )}
              <div className="mb-2 pr-6 text-xs tabular-nums text-muted-foreground">
                score {chunk.score.toFixed(3)}
              </div>
              <HighlightedText text={chunk.text} spans={spans ?? []} />
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
