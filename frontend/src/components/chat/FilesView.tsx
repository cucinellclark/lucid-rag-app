/** The data files a find_data_files call matched: links to the Globus
collection, to the file browser's preview, and to the plate viewer. Links are
built here from indexed paths; the model never writes them. */

import { useState } from 'react'
import { Check, Copy, Download, ExternalLink, Eye, FolderOpen, Images } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { FileItem, FilesViewRef } from '@/components/chat/viewRef'
import { PLATE_LABEL_OVERRIDES } from '@/files/labels'
import { browseHref, plateHref } from '@/files/links'
import { experimentTitle } from '@/lib/catalog'
import { baseName, downloadUrl, fileUrl, formatBytes, parentPath, previewKind, splitPath } from '@/lib/globus'

const SHOWN = 8
// The same limit as LARGE_FILE_BYTES in chat_tools.py.
const LARGE = 5e9

const ACTION = 'inline-flex items-center gap-1 text-xs text-primary hover:underline'

function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      // Undefined on plain http, which is how dev is often opened.
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('failed')
    }
    setTimeout(() => setState('idle'), 2000)
  }
  return (
    <button type="button" onClick={() => void copy()} className={ACTION}>
      {state === 'copied' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy blocked by browser' : label}
    </button>
  )
}

function Row({ item }: { item: FileItem }) {
  const where = experimentTitle(splitPath(item.path)[0] ?? '')

  if (item.type === 'plate') {
    const fix = PLATE_LABEL_OVERRIDES[item.path]
    const measured = fix?.measured_at ?? item.measured_at
    return (
      <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{fix?.text ?? item.title ?? baseName(item.path)}</div>
          <div className="text-xs text-muted-foreground">
            {where}
            {measured && ` · imaged ${measured}`}
            {fix?.note && ` · ${fix.note}`}
          </div>
        </div>
        <Link to={plateHref(item.path)} className={ACTION}>
          <Images className="h-3 w-3" /> View plate
        </Link>
      </li>
    )
  }

  const name = baseName(item.path)
  const url = fileUrl(item.path)
  const canPreview = previewKind({ name, ext: '', size: item.size }) !== 'none'
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
      <div className="min-w-0 flex-1 basis-60">
        <div className="text-sm font-medium break-all">{name}</div>
        <div className="text-xs text-muted-foreground" title={item.path}>
          {where} · {formatBytes(item.size)}
          {item.size > LARGE && ' · large: use a Globus transfer'}
        </div>
      </div>
      <a
        href={downloadUrl(item.path)}
        title={`Download ${name} (${formatBytes(item.size)})`}
        className="inline-flex items-center gap-1 rounded border bg-background px-2 py-0.5 text-xs font-medium hover:bg-muted"
      >
        <Download className="h-3 w-3" /> Download
      </a>
      {/* Only for types a browser can show; the rest are download-only. */}
      {canPreview && (
        <>
          <a href={url} target="_blank" rel="noreferrer" className={ACTION}>
            <ExternalLink className="h-3 w-3" /> Open
          </a>
          <Link to={browseHref(parentPath(item.path), name)} className={ACTION}>
            <Eye className="h-3 w-3" /> Preview
          </Link>
        </>
      )}
      <CopyButton text={url} label="Copy link" />
    </li>
  )
}

export function FilesView({ view }: { view: FilesViewRef }) {
  const [all, setAll] = useState(false)
  if (!view.items.length) return null
  const items = all ? view.items : view.items.slice(0, SHOWN)
  const files = view.items.filter((i) => i.type !== 'plate')
  const noun = files.length ? 'data file' : 'plate'
  return (
    <div className="my-3 rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5">
        <span className="mr-auto text-xs font-medium text-muted-foreground">
          {view.total.toLocaleString()} {noun}
          {view.total === 1 ? '' : 's'}
          {view.total > view.items.length && `, first ${view.items.length} listed`}
        </span>
        {files.length > 1 && (
          <CopyButton text={files.map((i) => fileUrl(i.path)).join('\n')} label={`Copy ${files.length} links`} />
        )}
        {view.folder && (
          <Link to={browseHref(view.folder)} className={ACTION}>
            <FolderOpen className="h-3 w-3" /> Open folder
          </Link>
        )}
      </div>
      <ul className="divide-y">
        {items.map((i) => (
          <Row key={i.path} item={i} />
        ))}
      </ul>
      <div className="flex items-center gap-3 border-t px-3 py-1.5 text-[11px] text-muted-foreground">
        {view.items.length > SHOWN && (
          <button type="button" onClick={() => setAll((v) => !v)} className="text-primary hover:underline">
            {all ? 'Show fewer' : `Show all ${view.items.length}`}
          </button>
        )}
        {view.indexed_at && <span className="ml-auto">File list from {view.indexed_at}</span>}
      </div>
    </div>
  )
}
