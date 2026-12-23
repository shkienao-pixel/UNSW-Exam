'use client'
import { useEffect, useState } from 'react'
import { Check, ChevronUp, Copy, ExternalLink, LoaderCircle, RotateCcw } from 'lucide-react'
import highlight from 'rehype-highlight'
import { useStudyImage } from '@/hooks/useStudyImage'
import { useAnswer } from '@/features/bilingual/useAnswer'
import { AnswerContent } from '@/features/bilingual/AnswerPair'
import { Markdown } from '@/design/Markdown'
import { Notice, Tool } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { fileUrl, sourceLink } from '@/features/resources/files'
import type { Message } from './history'

export function Attachment({ file, show }: { file: File; show: (url: string) => void }) {
  const zh = useLang().lang === 'zh'
  const [url, set] = useState('')
  useEffect(() => {
    const src = URL.createObjectURL(file)
    set(src)
    return () => URL.revokeObjectURL(src)
  }, [file])
  if (!url) return null
  return (
    <button type="button" className="ask-preview" onClick={() => show(url)}>
      <img src={url} alt={zh ? '查看附件' : 'View attachment'} />
    </button>
  )
}

function Illustration({ src, show, title }: { src: string; show: (url: string) => void; title: string }) {
  const { url, version, unavailable, fallback } = useStudyImage(src)
  return (
    fallback || (
      <button type="button" className="ask-preview" onClick={() => show(url)}>
        <img key={version} src={url} alt={title} onError={unavailable} />
      </button>
    )
  )
}

export function Reply({
  courseId,
  message,
  slow,
  show,
  retry,
}: {
  courseId: string
  message: Message
  slow: boolean
  show: (url: string) => void
  retry?: () => void
}) {
  const zh = useLang().lang === 'zh'
  const [copied, mark] = useState(false)
  const [error, report] = useState(false)
  const [folded, fold] = useState(false)
  const pending = message.state === 'typing'
  // A token may split the bilingual heading. Do not show half a marker or
  // request a second translation while the reply is still arriving.
  const content = pending
    ? message.content.replace(/【(?:[a-z]{0,7}|中|中文)$/i, '').replace(/【(?:English|中文)】\s*$/i, '')
    : message.content
  const answer = useAnswer(courseId, content || '', !message.state && !folded)
  async function copy() {
    try {
      await navigator.clipboard.writeText(answer.copyText || message.content)
      report(false)
      mark(true)
      setTimeout(() => mark(false), 1800)
    } catch {
      report(true)
    }
  }
  const image = fileUrl(message.imageUrl)
  return (
    <article className="ask-reply">
      <header className="spread">
        <strong>Exam Master</strong>
        <div className="cluster">
          {message.content && !pending && (
            <>
              <Tool
                label={copied ? (zh ? '已复制' : 'Copied') : zh ? '复制回答' : 'Copy answer'}
                onClick={copy}
              >
                {copied ? <Check size={16} /> : <Copy size={15} />}
              </Tool>
              <Tool
                aria-expanded={!folded}
                label={folded ? (zh ? '展开回答' : 'Expand answer') : zh ? '收起回答' : 'Collapse answer'}
                onClick={() => fold(!folded)}
              >
                <ChevronUp size={16} />
              </Tool>
            </>
          )}
        </div>
      </header>
      {pending && !message.content && (
        <p className="fine cluster" role="status">
          <LoaderCircle className="animate-spin" size={16} />
          {slow
            ? zh
              ? '仍在思考，可以先最小化窗口。'
              : 'Still working. You can minimize this window.'
            : zh
              ? '正在思考…'
              : 'Thinking…'}
        </p>
      )}
      {!folded && (
        <>
          {content && (
            <AnswerContent
              answer={answer}
              render={(text) =>
                pending ? (
                  <div className="stream-text">{text}</div>
                ) : (
                  <Markdown highlight={highlight}>{text}</Markdown>
                )
              }
            />
          )}
          {image && <Illustration key={image} src={image} show={show} title={zh ? '配图' : 'Illustration'} />}
          {!!message.sources?.length && (
            <section className="ask-sources">
              <p className="fine">{zh ? '参考资料' : 'Sources'}</p>
              {message.sources.map((source, i) =>
                sourceLink(courseId, source) ? (
                  <a
                    key={i}
                    className="action-link"
                    href={sourceLink(courseId, source)}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {source.file_name}
                    <ExternalLink size={14} />
                  </a>
                ) : (
                  <span key={i}>{source.file_name}</span>
                ),
              )}
            </section>
          )}
        </>
      )}
      {message.state === 'stopped' && <p className="fine">{zh ? '已停止接收回答。' : 'Response stopped.'}</p>}
      <Notice>
        {error && (zh ? '未能复制，请手动选择文字。' : 'Copy failed. Select the text manually.')}
      </Notice>
      <Notice>{message.error}</Notice>
      {retry && (
        <button type="button" className="action-link" onClick={retry}>
          <RotateCcw size={14} />
          {zh ? '重新提问' : 'Ask again'}
        </button>
      )}
    </article>
  )
}
