'use client'
import { useId } from 'react'
import Link from 'next/link'
import { ArrowUp } from 'lucide-react'
import { CourseScope } from '@/components/CourseTitle'
import { price } from '@/features/credits/pricing'
import { StudyMarkdown } from '@/design/StudyMarkdown'
import { useLang } from '@/lib/i18n'
import type { Course } from '@/lib/types'
import SourceMenu from '@/features/sources/QuestionSources'
import type { Composer } from './useComposers'
import './review.css'

interface Props {
  course: Course
  question: string
  composer: Composer
  submit: () => void
  cancel: () => void
  hide: () => void
  busy: boolean
  insufficient: boolean
  balance?: number | null
}

export function ReviewForm({
  course,
  question,
  composer,
  submit,
  cancel,
  busy,
  insufficient,
  balance,
  hide,
}: Props) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const id = useId()
  const { draft, patch, hasPrevious, source } = composer
  const words = draft.trim().match(/\S+/g)?.length ?? 0
  return (
    <>
      <div className="window-scope review-scope">
        <CourseScope course={course} />
        {balance != null && (
          <span className="fine">
            {zh ? '余额 ' : 'Balance '}
            {balance.toLocaleString()}
          </span>
        )}
      </div>
      <div className="window-scroll review-sheet">
        <section>
          <div className="review-label">{zh ? '原题' : 'Question'}</div>
          <div className="review-prompt">
            <StudyMarkdown text={question} />
          </div>
          <div className="review-label">
            <label htmlFor={id}>{zh ? '我的英文试答' : 'My answer'}</label>
            <span>
              {words}
              {zh ? ' 词' : words === 1 ? ' word' : ' words'}
            </span>
          </div>
          <textarea
            id={id}
            lang="en"
            autoComplete="off"
            value={draft}
            aria-describedby={id + '-detail'}
            placeholder="Write your answer in English…"
            onChange={(e) => patch({ draft: e.target.value })}
            onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
          />
          <p className="fine" id={id + '-detail'}>
            {zh
              ? 'AI 会检查概念和语法，给出英文参考答案，用中文解释改法。'
              : 'Get feedback on concepts and grammar, an exam-ready answer in English and explanations in Chinese.'}
          </p>
          <div className="review-source">
            <span>{zh ? '参考资料' : 'Sources'}</span>
            <SourceMenu
              courseId={course.id}
              value={source}
              set={(value) => patch({ source: value })}
              busy={busy}
            />
          </div>
        </section>
      </div>
      <footer className="review-actions">
        <button className="action-link" type="button" onClick={cancel}>
          {hasPrevious ? (zh ? '回到原草稿' : 'Restore draft') : zh ? '返回闪卡' : 'Cancel'}
        </button>
        {insufficient ? (
          <Link className="btn primary" prefetch={false} href="/credits" onClick={hide}>
            {zh ? '积分不足，去充值' : 'Buy credits'}
          </Link>
        ) : (
          <button className="btn primary" type="button" disabled={!draft.trim() || busy} onClick={submit}>
            <ArrowUp size={16} strokeWidth={2.75} />
            {busy
              ? zh
                ? '正在回答上一题'
                : 'Tutor busy'
              : (zh ? '发送' : 'Send') + ' · ' + price('gen_ask', lang)}
          </button>
        )}
      </footer>
    </>
  )
}
