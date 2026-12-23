'use client'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { PenLine, RotateCw, ChevronUp, Sparkles } from 'lucide-react'
import { useDock } from '@/features/windows/Dock'
import { useWorkspace } from '@/features/workspace/Workspace'
import { EnglishCount } from '@/features/bilingual/EnglishCount'
import { useLang } from '@/lib/i18n'
import { AnswerPair } from '@/features/bilingual/AnswerPair'
import { splitAnswer } from '@/features/bilingual/parts'
import type { VocabCard } from './deck'

export function StudyText({ text }: { text: string }) {
  const { en, zh } = splitAnswer(text)
  if (!en || !zh) return <>{text}</>
  return (
    <span className="study-text">
      <span lang="en">{en}</span>
      <span lang="zh">{zh}</span>
    </span>
  )
}

export function TermCard({
  card,
  courseId,
  flipped,
  flip,
}: {
  card: VocabCard
  courseId: string
  flipped: boolean
  flip: () => void
}) {
  const zh = useLang().lang === 'zh'
  const { ask } = useDock()
  const { guest } = useWorkspace()
  // Only an explicit review action copies a draft to the local, editable composer.
  const anotherCourseBusy = !!ask.responding && ask.responding !== courseId
  const [writing, setWriting] = useState(false)
  const [draft, write] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const writer = useRef<HTMLButtonElement>(null)
  const prompt = useId()
  const privacy = useId()
  const origin = useRef<{ x: number; y: number } | null>(null)
  const front = useRef<HTMLButtonElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const focusAfter = useRef(false)
  const change = () => {
    focusAfter.current =
      document.activeElement === front.current ||
      document.activeElement === field.current ||
      document.activeElement === back.current
    flip()
  }
  useLayoutEffect(() => {
    if (focusAfter.current) (flipped ? back : front).current?.focus({ preventScroll: true })
    focusAfter.current = false
  }, [flipped])
  useLayoutEffect(() => {
    if (!writing) return
    const input = field.current
    if (!input) return
    input.focus({ preventScroll: true })
    const reveal = () => {
      if (document.activeElement !== input) return
      input.scrollIntoView({ block: 'nearest' })
    }
    reveal()
    // The onscreen keyboard can change the available height after the first focus.
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', reveal)
    return () => viewport?.removeEventListener('resize', reveal)
  }, [writing])
  function collapse() {
    setWriting(false)
    requestAnimationFrame(() => writer.current?.focus({ preventScroll: true }))
  }
  const hint = (
    <>
      <RotateCw size={15} />
      {zh ? '轻点翻面' : 'Tap to flip'}
      <kbd>Space</kbd>
    </>
  )
  return (
    <div
      className="turntable"
      onTouchStart={(e) => {
        const t = e.touches[0]
        origin.current =
          e.touches.length === 1 && !(e.target as HTMLElement).closest('.card-try,.draft-compare')
            ? { x: t.clientX, y: t.clientY }
            : null
      }}
      onTouchEnd={(e) => {
        const t = e.changedTouches[0],
          o = origin.current
        origin.current = null
        if (
          o &&
          t &&
          Math.abs(t.clientX - o.x) > 60 &&
          Math.abs(t.clientY - o.y) < 35 &&
          !window.getSelection()?.toString()
        )
          change()
      }}
      onTouchCancel={() => {
        origin.current = null
      }}
    >
      <div className={'term-sides' + (flipped ? ' showing-solution' : '')}>
        <div className="deck-flip front-plane" inert={flipped}>
          <span className="pill blue">{zh ? '知识卡' : 'Concept'}</span>
          <button ref={front} type="button" id={prompt} className="deck-prompt term-front" onClick={change}>
            <StudyText text={card.front} />
          </button>
          {writing ? (
            <div className="card-try answer-draft">
              <div className="draft-caption">
                <span id={privacy}>{zh ? '英文试答 · 换卡后清除' : 'Draft for this card only'}</span>
                <EnglishCount text={draft} />
                <button
                  type="button"
                  className="action-link"
                  onClick={collapse}
                  aria-label={zh ? '收起试答' : 'Collapse draft'}
                >
                  <ChevronUp size={16} />
                </button>
              </div>
              <textarea
                ref={field}
                aria-describedby={prompt + ' ' + privacy}
                lang="en"
                aria-label={zh ? '英文试答' : 'Your English answer'}
                placeholder="Write your answer in English…"
                autoComplete="off"
                rows={3}
                value={draft}
                onChange={(e) => write(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    collapse()
                  }
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault()
                    change()
                  }
                }}
              />
            </div>
          ) : (
            <div className="card-tools">
              <button
                type="button"
                className="card-try try-action"
                ref={writer}
                onClick={() => setWriting(true)}
              >
                <PenLine size={15} />
                {draft.trim() ? (zh ? '修改试答' : 'Edit draft') : zh ? '英文试答' : 'Write in English'}
              </button>
              <span className="fine cluster">{hint}</span>
            </div>
          )}
        </div>
        <div className="deck-flip term-back" inert={!flipped}>
          <span className="pill blue">{zh ? '参考答案' : 'Model answer'}</span>
          {flipped && (
            <div className="deck-answer">
              {draft.trim() && (
                <div className="draft-compare">
                  <div className="draft-caption">
                    <span>{zh ? '我的试答' : 'My answer'}</span>
                    {!guest && (
                      <button
                        type="button"
                        className="action-link review-english"
                        disabled={anotherCourseBusy}
                        onClick={() =>
                          ask.showAsk({ courseId, kind: 'review', text: draft.trim(), question: card.front })
                        }
                      >
                        <Sparkles size={14} />
                        {anotherCourseBusy
                          ? zh
                            ? '问答进行中'
                            : 'Tutor busy'
                          : zh
                            ? '转到 AI 润色'
                            : 'Review with AI'}
                      </button>
                    )}
                  </div>
                  <p lang="en" dir="auto">
                    {draft.trim()}
                  </p>
                </div>
              )}
              <AnswerPair courseId={courseId} text={card.back} />
            </div>
          )}
          <button type="button" ref={back} className="fine cluster deck-return" onClick={change}>
            {hint}
          </button>
        </div>
      </div>
    </div>
  )
}
