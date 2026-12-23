'use client'

import { ChevronLeft, ChevronRight, Minus, Plus, BookOpen } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Button, Loading } from '@/design/ui'
import { useAuth } from '@/lib/auth-context'
import { artifacts } from '@/lib/http/courses'
import { fileUrl, signedStorage } from './files'
import { useLang } from '@/lib/i18n'
import type { Artifact } from '@/lib/types'
import { openPdf, positionKey, readInside, rememberPage, savedPage, type OpenPdf } from './pdf'
import { PdfPage } from './PdfPage'
import './pdf.css'

type Props = {
  url: string
  material: Pick<Artifact, 'id' | 'course_id' | 'file_name'>
  initialPage?: number
}

function PageView({
  pdf,
  position,
  initialPage,
  onError,
}: {
  pdf: OpenPdf
  position: string | null
  initialPage?: number
  onError: () => void
}) {
  const zh = useLang().lang === 'zh'
  const count = pdf.document.numPages
  const [page, go] = useState(() =>
    initialPage && Number.isSafeInteger(initialPage) && initialPage > 0 && initialPage <= count
      ? initialPage
      : savedPage(position, count),
  )
  const [zoom, setZoom] = useState(100)
  const save = useCallback(() => rememberPage(position, page), [position, page])
  const jump = (n: number) => {
    if (Number.isSafeInteger(n) && n >= 1 && n <= count) go(n)
  }
  return (
    <>
      <div className="pdf-bar" role="group" aria-label={zh ? 'PDF 阅读' : 'PDF reader'}>
        <div>
          <button
            type="button"
            aria-label={zh ? '上一页讲义' : 'Previous PDF page'}
            disabled={page <= 1}
            onClick={() => jump(page - 1)}
          >
            <ChevronLeft />
          </button>
          <input
            key={page}
            aria-label={zh ? '讲义页码' : 'PDF page number'}
            inputMode="numeric"
            autoComplete="off"
            defaultValue={page}
            maxLength={String(count).length}
            style={{ width: Math.max(32, String(count).length * 9 + 12) }}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
            onBlur={(e) => {
              jump(Number(e.currentTarget.value))
              e.currentTarget.value = String(page)
            }}
          />
          <span aria-hidden="true">/ {count}</span>
          <span className="sr-only" role="status">
            {zh ? '第 ' + page + ' 页，共 ' + count + ' 页' : 'Page ' + page + ' of ' + count}
          </span>
          <button
            type="button"
            aria-label={zh ? '下一页讲义' : 'Next PDF page'}
            disabled={page >= count}
            onClick={() => jump(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
        <div>
          <button
            type="button"
            aria-label={zh ? '缩小讲义' : 'Zoom out'}
            disabled={zoom <= 75}
            onClick={() => setZoom(zoom - 25)}
          >
            <Minus />
          </button>
          <button
            type="button"
            className="pdf-zoom"
            aria-label={(zh ? '还原大小' : 'Reset zoom') + ' · ' + zoom + '%'}
            onClick={() => setZoom(100)}
          >
            {zoom}%
          </button>
          <button
            type="button"
            aria-label={zh ? '放大讲义' : 'Zoom in'}
            disabled={zoom >= 250}
            onClick={() => setZoom(zoom + 25)}
          >
            <Plus />
          </button>
        </div>
      </div>
      <PdfPage pdf={pdf} page={page} zoom={zoom} onReady={save} onError={onError} onPage={jump} />
    </>
  )
}

type State = 'original' | 'loading' | 'unavailable' | 'web' | OpenPdf

function Reader({ url, material, position, initialPage }: Props & { position: string | null }) {
  const { course_id: course, id, file_name: title } = material
  const [currentUrl, replaceUrl] = useState(url)
  const [percent, progress] = useState(0)
  const zh = useLang().lang === 'zh'
  const [state, set] = useState<State>(() =>
    typeof window !== 'undefined' && readInside(url, location.origin) ? 'loading' : 'original',
  )
  const [attempt, retry] = useState(0)
  const failed = useCallback(() => set('unavailable'), [])
  const active = state === 'loading' || typeof state !== 'string'
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const { signal } = controller
    let timeout: number
    let last = -1
    let activity = Date.now()
    function check() {
      const left = 30000 - (Date.now() - activity)
      if (left <= 0) {
        controller.abort()
        failed()
      } else timeout = window.setTimeout(check, left)
    }
    function received(value: number) {
      if (signal.aborted) return
      activity = Date.now()
      if (last !== value) {
        last = value
        progress(value)
      }
    }
    // Retrying a private file always rechecks access. Never buy it or reuse an expired link.
    async function load() {
      if (signal.aborted) return
      let source = url
      if (attempt && signedStorage(url)) {
        const link = await artifacts.link(course, id)
        if (signal.aborted) return
        const refreshed = fileUrl(link.storage_url)
        if (!refreshed) throw new Error('Missing document')
        source = refreshed
        replaceUrl(source)
      }
      const result = await openPdf(source, signal, received)
      if (!signal.aborted) set(result ?? (attempt || signedStorage(source) ? 'unavailable' : 'web'))
    }
    check()
    Promise.resolve()
      .then(load)
      .catch(() => {
        if (!signal.aborted) failed()
      })
      .finally(() => window.clearTimeout(timeout))
    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [active, url, course, id, attempt, failed])

  function request() {
    progress(0)
    retry((n) => n + 1)
    set('loading')
  }

  if (state === 'web') return <iframe title={title} src={currentUrl} referrerPolicy="no-referrer" />
  if (state === 'original')
    return (
      <div className="pdf-reader">
        <div className="pdf-bar">
          <span>{zh ? '浏览器预览' : 'Browser preview'}</span>
          <Button className="small tinted" onClick={request}>
            <BookOpen size={15} />
            {zh ? '逐页阅读' : 'Page view'}
          </Button>
        </div>
        <iframe title={title} src={currentUrl} referrerPolicy="no-referrer" />
      </div>
    )
  return (
    <div className="pdf-reader">
      {state === 'loading' ? (
        <Loading
          text={
            (zh ? '正在打开讲义' : 'Opening PDF') +
            (percent > 0 && percent < 100 ? ' · ' + percent + '%' : '')
          }
        />
      ) : state === 'unavailable' ? (
        <div className="pdf-fallback">
          <BookOpen size={32} />
          <strong>{zh ? '暂时不能逐页阅读' : 'Page view unavailable'}</strong>
          <p className="fine">
            {zh
              ? '可以重试，或使用浏览器预览。也可以在新窗口打开原文件。'
              : 'Try again or use the browser preview. You can also open the original in a new tab.'}
          </p>
          <div className="cluster">
            <Button className="small primary" onClick={request}>
              {zh ? '重试' : 'Retry'}
            </Button>
            <Button className="small tinted" onClick={() => set('original')}>
              {zh ? '浏览器预览' : 'Browser preview'}
            </Button>
          </div>
        </div>
      ) : (
        <PageView pdf={state} initialPage={initialPage} position={position} onError={failed} />
      )}
    </div>
  )
}

export function PdfReader({ url, material, initialPage }: Props) {
  const { user } = useAuth()
  const position = positionKey(user?.id, material)
  return (
    <Reader
      key={position + ':' + url + ':' + initialPage}
      initialPage={initialPage}
      material={material}
      url={url}
      position={position}
    />
  )
}
