/** Download a chart as PNG or its rows as CSV (docs/CHART_INTERACTION_PLAN.md, F). */

function save(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** A file name from a chart title: "CDKN1A · bulk RNA-seq" -> "CDKN1A-bulk-RNA-seq". */
export function fileStem(title: string): string {
  return title.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'chart'
}

/** Draw the first chart SVG inside `container` onto a white PNG, at twice the
 * on-screen size. Only the plot is drawn: titles and legends are HTML. */
export async function downloadPng(container: HTMLElement, filename: string): Promise<void> {
  const svg = container.querySelector('svg.recharts-surface')
  if (!(svg instanceof SVGSVGElement)) return
  const { width, height } = svg.getBoundingClientRect()
  const clone = svg.cloneNode(true) as SVGSVGElement
  // Drop the hover band and tooltip: they are where the mouse was, not data.
  clone.querySelectorAll('.recharts-tooltip-cursor, .recharts-active-dot').forEach((el) => el.remove())
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(width))
  clone.setAttribute('height', String(height))
  clone.style.fontFamily = getComputedStyle(svg).fontFamily
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('Could not draw the chart'))
      img.src = url
    })
    const scale = 2
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(width * scale)
    canvas.height = Math.ceil(height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.scale(scale, scale)
    ctx.drawImage(img, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (blob) save(blob, filename)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function csvCell(value: unknown): string {
  if (value == null) return ''
  const text = String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Rows as CSV, columns in the order of the first row's keys. */
export function downloadCsv(rows: Record<string, unknown>[], filename: string): void {
  if (!rows.length) return
  const columns = Object.keys(rows[0])
  const lines = [columns.join(','), ...rows.map((row) => columns.map((c) => csvCell(row[c])).join(','))]
  save(new Blob([lines.join('\n') + '\n'], { type: 'text/csv' }), filename)
}
