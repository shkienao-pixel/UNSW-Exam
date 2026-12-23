import { useEffect, useRef, useState } from 'react'
import type { PDFPageProxy, RenderTask, TextLayer } from 'pdfjs-dist'
import { pageScale, type OpenPdf } from './pdf'
import { Loading } from '@/design/ui'
import { useLang } from '@/lib/i18n'

interface Props {
  pdf: OpenPdf
  page: number
  zoom: number
  onError: () => void
  onReady: () => void
  onPage: (n: number) => void
}

export function PdfPage({ pdf, page, zoom, onError, onReady, onPage }: Props) {
  const zh = useLang().lang === 'zh'
  const view = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const [drawn, painted] = useState(0)
  const ready = drawn === page

  useEffect(() => {
    view.current?.scrollTo({ top: 0, left: 0 })
  }, [page])
  useEffect(() => {
    const viewEl = view.current!
    const host = sheet.current!
    let version = 0
    let job: RenderTask | undefined
    let layer: TextLayer | undefined
    let rendered: PDFPageProxy | undefined
    let size = ''
    function cancel() {
      version++
      job?.cancel()
      layer?.cancel()
      rendered?.cleanup()
    }
    async function draw() {
      const w = viewEl.clientWidth - 8,
        h = viewEl.clientHeight - 8
      if (w < 1 || h < 1 || size === w + 'x' + h) return
      size = w + 'x' + h
      cancel()
      const revision = version
      try {
        const source = await pdf.document.getPage(page)
        if (revision !== version) return
        rendered = source
        const { scale, pixels } = pageScale(
          w,
          h,
          source.getViewport({ scale: 1 }),
          zoom,
          window.devicePixelRatio || 1,
        )
        const viewport = source.getViewport({ scale })
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.floor(viewport.width * pixels))
        canvas.height = Math.max(1, Math.floor(viewport.height * pixels))
        canvas.setAttribute('aria-hidden', 'true')
        const selectable = document.createElement('div')
        selectable.className = 'pdf-text'
        selectable.style.setProperty('--total-scale-factor', String(viewport.scale * source.userUnit))
        job = source.render({ canvas, viewport, transform: [pixels, 0, 0, pixels, 0, 0] })
        await job.promise
        if (revision !== version) return
        host.style.width = viewport.width + 'px'
        host.style.height = viewport.height + 'px'
        host.replaceChildren(canvas, selectable)
        painted(page)
        onReady()
        // The page image remains usable if the PDF does not have extractable text.
        layer = new pdf.TextLayer({
          container: selectable,
          viewport,
          textContentSource: source.streamTextContent(),
        })
        await layer.render().catch(() => {})
      } catch {
        if (revision === version) onError()
      }
    }
    const observer = new ResizeObserver(() => {
      void draw()
    })
    observer.observe(viewEl)
    void draw()
    return () => {
      observer.disconnect()
      cancel()
    }
  }, [pdf, page, zoom, onError, onReady])

  return (
    <div
      className="pdf-scroll"
      ref={view}
      tabIndex={0}
      role="region"
      aria-busy={!ready}
      aria-label={zh ? '讲义第 ' + page + ' 页' : 'Document page ' + page}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
        if (e.key === 'PageDown' || e.key === 'PageUp') {
          e.preventDefault()
          onPage(page + (e.key === 'PageDown' ? 1 : -1))
        }
      }}
    >
      {!ready && <Loading />}
      <div key={page} ref={sheet} className="pdf-sheet" />
    </div>
  )
}
