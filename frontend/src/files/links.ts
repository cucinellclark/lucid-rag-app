import { encodePath } from '@/lib/globus'

/** Folder browser: the URL after /files/browse is the collection path. */
export const browseHref = (path: string, file?: string) =>
  `/files/browse${path ? '/' + encodePath(path) : ''}${file ? `?f=${encodeURIComponent(file)}` : ''}`

export const experimentHref = (id: string, tab?: string) =>
  `/files/e/${encodeURIComponent(id)}${tab ? `?tab=${encodeURIComponent(tab)}` : ''}`

/** Plate page: the URL after /files/p is the measurement folder's collection path. */
export const plateHref = (path: string) => `/files/p/${encodePath(path)}`

export const searchHref = (q: string) => `/files/browse?q=${encodeURIComponent(q)}`
