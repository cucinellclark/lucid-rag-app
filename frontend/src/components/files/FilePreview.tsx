import { useEffect, useState } from 'react'
import { Download, ExternalLink, X } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import {
  fetchHead,
  fileUrl,
  formatBytes,
  formatDate,
  joinPath,
  previewKind,
  type FileEntry,
} from '@/lib/globus'

const TABLE_ROWS = 100

/** Split the first chunk of a delimited file into rows, dropping a cut-off last line. */
function parseDelimited(text: string, partial: boolean, delim: string): string[][] {
  const lines = text.split(/\r?\n/)
  if (partial) lines.pop()
  return lines
    .filter((l) => l.length)
    .slice(0, TABLE_ROWS + 1)
    .map((l) => l.split(delim))
}

function TablePreview({ text, partial, delim }: { text: string; partial: boolean; delim: string }) {
  const rows = parseDelimited(text, partial, delim)
  if (!rows.length) return <p className="text-sm text-muted-foreground">Empty file.</p>
  const [head, ...body] = rows
  return (
    <div className="space-y-2">
      <div className="max-h-[60vh] overflow-auto rounded border">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-muted">
            <tr>
              {head.map((h, i) => (
                <th key={i} className="whitespace-nowrap px-2 py-1 text-left font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono">
            {body.map((r, i) => (
              <tr key={i} className="border-t">
                {r.map((c, j) => (
                  <td key={j} className="whitespace-nowrap px-2 py-0.5">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        {partial || body.length >= TABLE_ROWS ? `First ${body.length} rows shown.` : `${body.length} rows.`}
      </p>
    </div>
  )
}

interface Props {
  dir: string
  file: FileEntry
  onClose: () => void
}

export default function FilePreview({ dir, file, onClose }: Props) {
  const path = joinPath(dir, file.name)
  const url = fileUrl(path)
  const kind = previewKind(file)
  const [head, setHead] = useState<{ text: string; partial: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const needsText = kind === 'table' || kind === 'text'

  useEffect(() => {
    setHead(null)
    setError(null)
    if (!needsText) return
    let live = true
    fetchHead(path)
      .then((h) => live && setHead(h))
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [path, needsText])

  // A .txt of tab-separated columns (counts, diffexp, tpms) reads better as a table.
  const ext = file.ext.toLowerCase()
  const firstLine = head?.text.split('\n', 1)[0] ?? ''
  const delim = ext === 'csv' ? ',' : '\t'
  const asTable = kind === 'table' || (kind === 'text' && ext === 'txt' && firstLine.split('\t').length >= 3)

  return (
    <div className="flex h-full flex-col rounded-lg border bg-card">
      <div className="flex items-start gap-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="break-all text-sm font-semibold">{file.name}</h2>
          <p className="text-xs text-muted-foreground">
            {formatBytes(file.size)} · modified {formatDate(file.mtime)}
          </p>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close preview">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex gap-2 border-b px-4 py-2">
        <a href={url} download={file.name} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          <Download /> Download
        </a>
        <a href={url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
          <ExternalLink /> Open
        </a>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        {error && <p className="text-sm text-destructive">Could not load the file: {error}</p>}

        {needsText && !head && !error && <Spinner />}

        {head && asTable && <TablePreview text={head.text} partial={head.partial} delim={delim} />}

        {head && !asTable && (
          <>
            <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-all rounded border bg-muted/40 p-3 text-xs">
              {head.text}
            </pre>
            {head.partial && (
              <p className="mt-2 text-xs text-muted-foreground">First {formatBytes(head.text.length)} shown.</p>
            )}
          </>
        )}

        {kind === 'image' && <img src={url} alt={file.name} className="max-w-full rounded border" />}

        {kind === 'pdf' && <iframe src={url} title={file.name} className="h-[70vh] w-full rounded border" />}

        {kind === 'html' && (
          // No scripts: the page is shown as a document only.
          <iframe src={url} title={file.name} sandbox="" className="h-[70vh] w-full rounded border bg-white" />
        )}

        {kind === 'none' && (
          <p className="text-sm text-muted-foreground">
            No preview for this kind of file{file.size > 1e9 ? ` (${formatBytes(file.size)})` : ''}. Use Download, or
            transfer it with Globus.
          </p>
        )}
      </div>
    </div>
  )
}
