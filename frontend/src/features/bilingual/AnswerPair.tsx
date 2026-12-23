'use client'
import type { ReactNode } from 'react'
import { StudyMarkdown } from '@/design/StudyMarkdown'
import { LoaderCircle, RotateCw } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { useAnswer } from './useAnswer'
import { splitAnswer } from './parts'
import './bilingual.css'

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

type ContentProps = {
  answer: ReturnType<typeof useAnswer>
  compact?: boolean
  render?: (text: string) => ReactNode
}
export function AnswerContent({
  answer,
  compact,
  render = (text) => <StudyMarkdown text={text} />,
}: ContentProps) {
  const { values, missing, failed, retry } = answer
  const zh = useLang().lang === 'zh'
  if (values.shared) return <div className="parallel-shared">{render(values.shared)}</div>
  if (!values.en && !values.zh) return null
  return (
    <div className={'parallel-answer' + (compact ? ' concise' : '')}>
      {(['en', 'zh'] as const).map((lang) => {
        const text = values[lang]
        if (!text && missing !== lang) return null
        const language = lang === 'en' ? 'English' : '中文'
        return (
          <div key={lang} className={'parallel-line parallel-' + lang}>
            <span className="parallel-label" lang={lang}>
              {language}
            </span>
            {text ? (
              <div lang={lang} className="parallel-body">
                {render(text)}
              </div>
            ) : failed ? (
              <div className="parallel-status" role="status">
                {zh ? '暂时没有译文' : 'Translation unavailable'}
                <button type="button" className="action-link" onClick={retry}>
                  <RotateCw size={14} />
                  {zh ? '重新翻译' : 'Retry translation'}
                </button>
              </div>
            ) : (
              <div className="parallel-status" role="status">
                <LoaderCircle size={15} className="animate-spin" />
                {zh ? '正在翻译…' : 'Translating…'}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
export function AnswerPair({
  courseId,
  text,
  compact,
}: {
  courseId?: string
  text: string
  compact?: boolean
}) {
  const answer = useAnswer(courseId, text)
  return <AnswerContent answer={answer} compact={compact} />
}

export function ChoiceAnswer({
  courseId,
  letter,
  option,
}: {
  courseId?: string
  letter: string
  option?: string
}) {
  const value = option?.replace(/^[A-Z][.)]\s+/, '').trim()
  return (
    <div className="parallel-choice">
      <b>{letter}</b>
      {value && value !== letter && <AnswerPair courseId={courseId} text={value} compact />}
    </div>
  )
}
