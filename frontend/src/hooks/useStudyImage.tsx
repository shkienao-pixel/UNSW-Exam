'use client'
import { useState } from 'react'
import { Button } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { useResource } from '@/hooks/useResource'
import { imageLink } from '@/lib/http/media'
import { attachment } from '@/lib/attachments'

/** An expired link is renewed once, then the reader controls any retries. */
export function useStudyImage(src: string, questionId?: number) {
  const media = attachment(src)
  const [renew, resolve] = useState(!!media && !media.temporary)
  const [failed, fail] = useState(false)
  const [version, change] = useState(0)
  const zh = useLang().lang === 'zh'
  const fresh = useResource(renew ? src : null, () => imageLink(src, questionId, true))
  const url = renew ? (fresh.data ?? '') : src
  function unavailable() {
    if (media && !renew) resolve(true)
    else fail(true)
  }
  function retry() {
    fail(false)
    change((x) => x + 1)
    if (renew) void fresh.refresh()
  }
  const fallback =
    failed || fresh.error ? (
      <Button className="small" onClick={retry}>
        {zh ? '重新加载图片' : 'Reload image'}
      </Button>
    ) : !url || fresh.loading ? (
      <span className="fine" role="status">
        {zh ? '正在打开图片…' : 'Loading image…'}
      </span>
    ) : null
  return { url, version, unavailable, fallback }
}
