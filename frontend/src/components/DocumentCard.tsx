import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Eye, Download } from 'lucide-react'
import type { Document } from '@/lib/api'

interface DocumentCardProps {
  document: Document
  onView: (doc: Document) => void
}

export function DocumentCard({ document, onView }: DocumentCardProps) {
  const typeColor = {
    html: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200',
    pdf: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200',
    docx: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
  }

  return (
    <Card className="hover:shadow-md transition-shadow">
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <CardTitle className="text-base font-medium leading-tight">
            {document.title}
          </CardTitle>
          <Badge variant="secondary" className={typeColor[document.type]}>
            {document.type.toUpperCase()}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="default"
            onClick={() => onView(document)}
            className="flex items-center gap-2"
          >
            <Eye className="h-4 w-4" />
            View
          </Button>
          {document.downloadable && (
            <a
              href={document.originalPath ?? document.path}
              download={document.originalPath ? document.filename : document.filename.replace(/\.html$/, '') + '.html'}
            >
              <Button
                size="sm"
                variant="outline"
                className="flex items-center gap-2"
              >
                <Download className="h-4 w-4" />
                Download
              </Button>
            </a>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
