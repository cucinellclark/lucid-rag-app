import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { PdfViewer } from '@/components/PdfViewer'
import type { Document } from '@/lib/api'

interface DocumentViewerProps {
  document: Document | null
  open: boolean
  onClose: () => void
}

export function DocumentViewer({ document, open, onClose }: DocumentViewerProps) {
  if (!document) return null

  const isPdf = document.type === 'pdf'
  const pdfUrl = document.originalPath ?? document.path

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="!max-w-[95vw] max-h-[90vh] h-[90vh] w-full flex flex-col p-0">
        <DialogHeader className="px-6 py-4 border-b">
          <DialogTitle className="text-lg font-semibold pr-8">
            {document.title}
          </DialogTitle>
        </DialogHeader>
        <div className="flex-1 overflow-hidden">
          {isPdf ? (
            <PdfViewer url={pdfUrl} />
          ) : (
            <iframe
              src={document.path}
              className="w-full h-full border-0"
              title={document.title}
              sandbox="allow-same-origin allow-scripts"
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
