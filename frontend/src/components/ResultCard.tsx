import { ExternalLink } from 'lucide-react'

import type { Source } from '@/lib/api'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface Props {
  source: Source
}

export function ResultCard({ source }: Props) {
  const { metadata: m, content, score } = source

  return (
    <Card className="transition-shadow hover:shadow-md">
      <CardHeader>
        <CardTitle className="text-base leading-snug">{m.title || 'Untitled'}</CardTitle>
        {m.authors && (
          <CardDescription className="line-clamp-2">{m.authors}</CardDescription>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {m.year && <span>{m.year}</span>}
          {m.doi_url && (
            <a
              href={m.doi_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              {m.doi || 'View source'}
              <ExternalLink className="size-3" />
            </a>
          )}
          <span className="ml-auto tabular-nums">score {score.toFixed(3)}</span>
        </div>
      </CardHeader>
      <CardContent>
        <div className="rounded-md border bg-muted/30 p-3 text-sm whitespace-pre-wrap">
          {content}
        </div>
      </CardContent>
    </Card>
  )
}
