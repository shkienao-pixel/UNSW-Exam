import type { Artifact } from '@/lib/types'
import type { PDFDocumentProxy, TextLayer } from 'pdfjs-dist'
import { signedStorage } from './files'

export type OpenPdf = { document: PDFDocumentProxy; TextLayer: typeof TextLayer }
const limit = 50 * 1024 * 1024 // same as the material upload limit

export function readInside(url: string, origin: string) {
  const source = new URL(url)
  // Third-party websites may be embeddable but not readable across origins.
  return (
    source.origin === origin || signedStorage(url) || source.pathname.startsWith('/storage/v1/object/public/')
  )
}

export function positionKey(user: string | undefined, file: Pick<Artifact, 'course_id' | 'id'>) {
  if (!user) return null
  return 'exam:reading:v1:' + JSON.stringify([user, file.course_id, file.id])
}

export function savedPage(key: string | null, total: number) {
  try {
    const n = Number(key && sessionStorage.getItem(key))
    if (Number.isSafeInteger(n) && n >= 1 && n <= total) return n
  } catch {
    /* Storage may be disabled. */
  }
  return 1
}

export function rememberPage(key: string | null, page: number) {
  if (!key) return
  try {
    if (page === 1) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, String(page))
  } catch {
    /* Reading does not depend on persistence. */
  }
}

// An external file can be larger than an upload, even without Content-Length.
// Never forward app credentials or retain the bytes or signed link in storage.
type Progress = (n: number) => void
async function bytes(url: string, signal: AbortSignal, progress: Progress) {
  const response = await fetch(url, {
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal,
  })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new Error('Document unavailable')
  }
  const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()
  if (type && !['application/pdf', 'application/octet-stream', 'binary/octet-stream'].includes(type)) {
    await response.body.cancel()
    return null
  }
  const reader = response.body.getReader()
  let length = 0
  const chunks: Uint8Array[] = []
  const total = Number(response.headers.get('Content-Length'))
  try {
    if (total > limit) throw new Error('Large document')
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.length
      if (length > limit) throw new Error('Large document')
      chunks.push(value)
      progress(total > 0 ? Math.min(100, Math.floor((100 * length) / total)) : 0)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  const file = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    file.set(chunk, offset)
    offset += chunk.length
  }
  if (!new TextDecoder().decode(file.subarray(0, 1024)).includes('%PDF-')) throw new Error('Not a PDF')
  return file
}

export async function openPdf(url: string, signal: AbortSignal, progress: Progress): Promise<OpenPdf | null> {
  const data = await bytes(url, signal, progress)
  if (!data || signal.aborted) return null
  progress(100)
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
  if (signal.aborted) return null
  const assets = new URL('/pdfjs/' + pdf.version + '/', location.origin).href
  pdf.GlobalWorkerOptions.workerSrc = assets + 'pdf.worker.min.mjs'
  const job = pdf.getDocument({
    data,
    cMapUrl: assets + 'cmaps/',
    standardFontDataUrl: assets + 'standard_fonts/',
    iccUrl: assets + 'iccs/',
    wasmUrl: assets + 'wasm/',
    enableXfa: false,
  })
  // Avoid leaving a worker or a password prompt behind after closing the dialog.
  signal.addEventListener(
    'abort',
    () => {
      void job.destroy().catch(() => {})
    },
    { once: true },
  )
  const document = await job.promise
  return { document, TextLayer: pdf.TextLayer }
}

export function pageScale(
  width: number,
  height: number,
  base: { width: number; height: number },
  zoom: number,
  density: number,
) {
  const fit = Math.min(width / base.width, Math.max(1, height / base.height))
  const scale = (fit * zoom) / 100
  const w = scale * base.width
  const h = scale * base.height
  const pixels = Math.min(density, 2, 4096 / Math.max(w, h), Math.sqrt(6_000_000 / (w * h)))
  return { scale, pixels }
}
