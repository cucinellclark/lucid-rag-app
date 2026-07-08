import { ExternalLink } from 'lucide-react'

import type { HighlightSpan, PaperHit } from '@/lib/api'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { HighlightedText } from '@/components/HighlightedText'

interface Props {
  hit: PaperHit
  spans: HighlightSpan[] | null // null = highlighting still in progress
}

export function ResultCard({ hit, spans }: Props) {
  return (
    <Card className="relative transition-shadow hover:shadow-md">
      {/* Highlighting-in-progress indicator, absolutely positioned so it never shifts layout. */}
      {spans === null && (
        <Spinner className="absolute right-4 top-4 size-4 text-muted-foreground" />
      )}
      <CardHeader>
        <CardTitle className="pr-6 text-base leading-snug">{hit.title || 'Untitled'}</CardTitle>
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
          <span className="ml-auto tabular-nums">score {hit.score.toFixed(3)}</span>
        </div>
      </CardHeader>
      <CardContent>
        <div className="rounded-md border bg-muted/30 p-3">
          <HighlightedText text={hit.chunk_text} spans={spans ?? []} />
        </div>
      </CardContent>
    </Card>
  )
}
