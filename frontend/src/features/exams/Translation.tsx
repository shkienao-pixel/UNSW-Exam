'use client'

import { useEffect, useRef, useState } from 'react'
import { Languages, LoaderCircle } from 'lucide-react'
import { otherLanguage } from '@/features/bilingual/parts'
import { StudyMarkdown } from '@/design/StudyMarkdown'
import { useLang } from '@/lib/i18n'
import { translateTexts } from '@/lib/http/generation'
import { Notice } from '@/design/ui'
import './translation.css'

type Props = { courseId: string; texts: string[]; target?: 'zh' | 'en'; compact?: boolean }

function Translation({ courseId, texts, compact, target = otherLanguage(texts[0] ?? '') }: Props) {
  const zh = useLang().lang === 'zh'
  const [visible, show] = useState(false)
  const [translated, save] = useState<string[]>()
  const [loading, wait] = useState(false)
  const [error, fail] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])

  async function toggle() {
    if (pending.current) return
    if (translated) {
      show(!visible)
      return
    }
    const controller = new AbortController()
    pending.current = controller
    wait(true)
    fail(false)
    try {
      const result = await translateTexts(courseId, texts, target, controller.signal)
      if (controller.signal.aborted) return
      save(result)
      show(true)
    } catch {
      if (!controller.signal.aborted) fail(true)
    } finally {
      pending.current = null
      if (!controller.signal.aborted) wait(false)
    }
  }
  const label =
    target === 'zh'
      ? zh
        ? '显示中文翻译'
        : 'Show Chinese translation'
      : zh
        ? '显示英文翻译'
        : 'Show English translation'
  return (
    <div className="study-support">
      <button
        type="button"
        className="action-link self-start"
        onClick={toggle}
        aria-label={compact && !error && !visible && !loading ? label : undefined}
        aria-expanded={visible}
        aria-busy={loading}
        disabled={loading}
      >
        {loading ? (
          <LoaderCircle size={16} className="animate-spin" aria-hidden />
        ) : (
          <Languages size={16} aria-hidden />
        )}
        {loading
          ? zh
            ? '翻译中…'
            : 'Translating…'
          : error
            ? zh
              ? '重试翻译'
              : 'Retry translation'
            : visible
              ? zh
                ? '隐藏翻译'
                : 'Hide translation'
              : compact
                ? target === 'zh'
                  ? '中文'
                  : 'English'
                : label}
      </button>
      {error && (
        <Notice>
          {zh ? '翻译未完成，原题已保留。' : 'Translation incomplete. The original is still available.'}
        </Notice>
      )}
      {visible && translated && (
        <div className="parallel-question" lang={target}>
          {translated.map((line, i) => (
            <div className="translated-prompt" key={i}>
              {i > 0 && <b>{String.fromCharCode(64 + i)}</b>}
              <StudyMarkdown text={line} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function TranslatablePanel(props: Props) {
  return <Translation key={JSON.stringify([props.courseId, props.target, props.texts])} {...props} />
}
