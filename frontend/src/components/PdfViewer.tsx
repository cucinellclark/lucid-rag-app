import { useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()

interface PdfViewerProps {
  url: string
}

export function PdfViewer({ url }: PdfViewerProps) {
  const [numPages, setNumPages] = useState<number>(0)
  const containerRef = useRef<HTMLDivElement>(null)

  return (
    <div
      ref={containerRef}
      className="h-full overflow-auto flex flex-col items-center bg-muted/30 py-4 gap-4"
    >
      <Document
        file={url}
        onLoadSuccess={({ numPages }) => setNumPages(numPages)}
        loading={
          <p className="text-sm text-muted-foreground py-8">Loading PDF...</p>
        }
        error={
          <p className="text-sm text-destructive py-8">Failed to load PDF.</p>
        }
      >
        {Array.from({ length: numPages }, (_, i) => (
          <Page
            key={i + 1}
            pageNumber={i + 1}
            width={Math.min(
              (containerRef.current?.clientWidth ?? 900) - 48,
              1200,
            )}
            className="shadow-md"
          />
        ))}
      </Document>
    </div>
  )
}
