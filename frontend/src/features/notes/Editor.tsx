'use client'
import { useEffect, useRef, useState } from 'react'
import { useCreateBlockNote } from '@blocknote/react'
import { BlockNoteView } from '@blocknote/mantine'
import type { PartialBlock } from '@blocknote/core'
import { zh, en } from '@blocknote/core/locales'
import { imageLink } from '@/lib/http/media'
import { notes } from '@/lib/http/review'
import { useLang } from '@/lib/i18n'
import { errorMessage } from '@/lib/http/client'
import { Notice } from '@/design/ui'
import '@blocknote/mantine/style.css'
import './editor.css'

interface Props {
  initial: unknown[]
  change: (blocks: unknown[]) => void
  disabled: boolean
  guest: boolean
  uploading: (value: boolean) => void
}
export default function Editor({ initial, change, disabled, guest, uploading }: Props) {
  const { lang } = useLang()
  const chinese = lang === 'zh'
  const [dark, theme] = useState(() => matchMedia('(prefers-color-scheme:dark)').matches)
  const [failure, report] = useState('')
  const transfers = useRef(0)
  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme:dark)')
    const update = () => theme(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const opened = useRef(Date.now())
  const editor = useCreateBlockNote({
    initialContent: initial.length ? (initial as PartialBlock[]) : undefined,
    dictionary: chinese ? zh : en,
    domAttributes: {
      editor: { 'aria-label': chinese ? '笔记正文' : 'Note content', 'aria-multiline': 'true' },
    },
    resolveFileUrl: (value) => imageLink(value, undefined, Date.now() - opened.current >= 55 * 60 * 1000),
    uploadFile: async (image) => {
      transfers.current++
      uploading(true)
      report('')
      try {
        if (guest) throw new Error(chinese ? '登录后可上传图片。' : 'Sign in to upload images.')
        if (
          !['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(image.type) ||
          image.size > 10 * 1024 * 1024
        )
          throw new Error(
            chinese
              ? '仅支持 10 MB 以内的 PNG、JPEG、GIF 和 WebP 图片。'
              : 'Choose a PNG, JPEG, GIF or WebP image up to 10 MB.',
          )
        const { url } = await notes.uploadImage(image)
        return url
      } catch (e) {
        report(errorMessage(e))
        throw e
      } finally {
        transfers.current--
        uploading(transfers.current > 0)
      }
    },
  })
  // BlockNote also emits changes when its editable flag flips during a page transition.
  const previous = useRef<string | null>(null)
  if (previous.current === null) previous.current = JSON.stringify(editor.document)
  function changed() {
    const blocks = editor.document
    const serialized = JSON.stringify(blocks)
    if (previous.current === serialized) return
    previous.current = serialized
    change(blocks)
  }
  return (
    <>
      <Notice>{failure}</Notice>
      <BlockNoteView
        editor={editor}
        theme={dark ? 'dark' : 'light'}
        editable={!disabled}
        onChange={changed}
      />
    </>
  )
}
