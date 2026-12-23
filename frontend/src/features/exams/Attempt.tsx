'use client'

import { useState, useRef } from 'react'
import Link from 'next/link'
import { courseUrl } from '@/lib/navigation'
import {
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Flag,
  RotateCcw,
} from 'lucide-react'
import { Button, Confirm, Notice, Segments, Tool } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { errorMessage } from '@/lib/http/client'
import { exam } from '@/lib/http/exam'
import type { ExamQuestion } from '@/lib/types'
import { price, rates } from '@/features/credits/pricing'
import { SpendDialog } from '@/features/credits/SpendDialog'
import { score } from './answers'
import { usePaperAttempt } from './usePaperAttempt'
import { Question } from './Question'

type Action = 'reset' | 'exit' | 'submit' | null

export default function Attempt({
  courseId,
  draftKey,
  questions,
  onClose,
}: {
  courseId: string
  draftKey: string
  questions: ExamQuestion[]
  onClose: () => void
}) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const {
    attempt,
    index,
    review,
    setReview,
    submit,
    go: move,
    answer,
    flag,
    reset: resetAttempt,
    recovery,
    locked,
    recheck,
    dirty,
    saved,
  } = usePaperAttempt(courseId, questions, draftKey)
  const [focus, filter] = useState<string | null>(null)
  const sheets = useRef<HTMLDivElement>(null)
  const [uploading, setBusy] = useState(false)
  const busy = uploading || locked
  const [action, setAction] = useState<Action>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [favorites, setFavorites] = useState<Record<number, boolean>>(() =>
    Object.fromEntries(questions.map((q) => [q.id, !!q.is_favorite])),
  )
  const { flags, answers } = attempt
  const { answered, skipped, correct, wrong, ungraded, byId } = score(attempt)
  const item = questions[index]
  const mode = item.source_type === 'mock' ? (zh ? '模拟试卷' : 'Mock paper') : zh ? '往年真题' : 'Past paper'
  const number = (i: number) => (zh ? '第 ' + (i + 1) + ' 题' : 'Question ' + (i + 1))
  function status(id: number) {
    if (!answers[id]?.trim()) return { label: zh ? '未作答' : 'Unanswered', tone: '' }
    if (!review) return { label: zh ? '已作答' : 'Answered', tone: 'blue' }
    const value = byId.get(id)?.is_correct
    return value === true
      ? { label: zh ? '正确' : 'Correct', tone: 'green' }
      : value === false
        ? { label: zh ? '错误' : 'Incorrect', tone: 'red' }
        : { label: zh ? '待复核' : 'Needs review', tone: 'orange' }
  }
  const flagged = questions.flatMap(({ id }, i) => (flags[id] ? [i] : []))
  const blanks = questions.flatMap(({ id }, i) => (!answers[id]?.trim() ? [i] : []))
  const categories = [
    { id: 'green', label: zh ? '答对' : 'Correct', count: correct },
    { id: 'red', label: zh ? '答错' : 'Incorrect', count: wrong },
    { id: 'orange', label: zh ? '待复核' : 'Needs review', count: ungraded },
    { id: '', label: zh ? '未作答' : 'Unanswered', count: skipped },
  ]
  function jump(i: number) {
    if (busy) return
    setAction(null)
    go(i)
    // Restore the dialog trigger first, then put the student at the selected question.
    requestAnimationFrame(() => {
      const sheet = sheets.current?.querySelector<HTMLElement>('article')
      sheet?.focus({ preventScroll: true })
      sheet?.scrollIntoView({ block: 'start' })
    })
  }
  function go(i: number) {
    filter(null)
    move(i)
  }
  function questionLinks(positions: number[], label: string) {
    if (!positions.length) return null
    return (
      <div className="check-questions">
        <strong>
          {label} · {positions.length}
        </strong>
        <div>
          {positions.map((i) => (
            <button
              type="button"
              key={i}
              aria-label={(zh ? '检查' : 'Check ') + label + ' · ' + number(i)}
              onClick={() => jump(i)}
            >
              {i + 1}
            </button>
          ))}
        </div>
      </div>
    )
  }
  async function favorite() {
    if (saving) return
    const id = item.id
    setSaving(true)
    setError('')
    try {
      const result = await exam.toggleFavorite(courseId, id)
      setFavorites((prev) => ({ ...prev, [id]: result.is_favorite }))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  function reset() {
    filter(null)
    resetAttempt()
    setAction(null)
  }
  const submitLabel = (zh ? '交卷批改' : 'Submit') + ' · ' + price('exam_submit', lang)
  const actions = (
    <div className="cluster">
      <Tool label={zh ? '重置本次作答' : 'Reset attempt'} disabled={busy} onClick={() => setAction('reset')}>
        <RotateCcw size={17} />
      </Tool>
      <Button className="primary" disabled={!answered || busy} onClick={() => setAction('submit')}>
        {submitLabel}
      </Button>
    </div>
  )

  return (
    <div className="stack attempt">
      <div className="spread">
        <button
          className="action-link"
          disabled={uploading}
          onClick={() => (review || !dirty || saved ? onClose() : setAction('exit'))}
        >
          <ArrowLeft size={16} />
          {zh ? '返回试卷列表' : 'Back to papers'}
        </button>
        {!review ? (
          actions
        ) : (
          <div className="cluster">
            <Segments
              label={zh ? '回顾方式' : 'Review mode'}
              value={focus !== null ? 'filter' : review}
              options={[
                ['all', zh ? '整卷' : 'Full paper'],
                ['single', zh ? '逐题' : 'Per question'],
              ]}
              onChange={(key) => {
                filter(null)
                if (key !== 'filter') setReview(key)
              }}
            />
            <Button onClick={reset} className="primary">
              <RotateCcw size={16} />
              {zh ? '重新作答' : 'Try again'}
            </Button>
          </div>
        )}
      </div>
      <h1 className="page-title">{review ? (zh ? '试卷回顾' : 'Review') : mode}</h1>
      {!review &&
        dirty &&
        recovery === 'idle' &&
        (saved ? (
          <p className="fine" role="status">
            {zh ? '草稿已暂存至当前标签页。' : 'Draft saved in this tab.'}
          </p>
        ) : (
          <Notice tone="warning">
            {zh
              ? '无法暂存，请在离开前交卷。'
              : 'Unable to save the draft in this tab. Submit before leaving.'}
          </Notice>
        ))}
      {!review && recovery !== 'idle' && (
        <Notice tone={recovery === 'missing' || recovery === 'unavailable' ? 'warning' : 'info'}>
          {recovery === 'checking'
            ? zh
              ? '正在查询交卷结果…'
              : 'Checking the submission…'
            : recovery === 'pending'
              ? zh
                ? '正在批改。可以先返回试卷列表，稍后继续查看。'
                : 'Grading in progress. You can return to the list and check later.'
              : recovery === 'missing'
                ? zh
                  ? '暂未查到结果。可以再次查询，或用原答案重新确认交卷。'
                  : 'No result yet. Check again or confirm submission with the same answers.'
                : zh
                  ? '暂时无法确认交卷结果，未自动重新交卷。'
                  : 'We could not confirm the result. Your paper has not been resubmitted.'}
          {!['checking', 'pending'].includes(recovery) && (
            <>
              {' '}
              <button className="action-link" type="button" onClick={recheck}>
                {zh ? '再次查询' : 'Check again'}
              </button>
            </>
          )}
        </Notice>
      )}
      {review && (
        <div className="panel paper-result">
          <div className="paper-score" role="group" aria-label={zh ? '筛选回顾题目' : 'Filter paper'}>
            {categories.map(({ id, label, count }) => (
              <button
                type="button"
                key={id}
                disabled={!count}
                aria-pressed={focus === id}
                aria-label={(zh ? '只看' : 'Show ') + label + ' · ' + count}
                onClick={() => {
                  setReview('all')
                  filter(focus === id ? null : id)
                }}
              >
                <b>{count}</b>
                <span>{label}</span>
              </button>
            ))}
          </div>
          <div className="spread review-jumps">
            {focus !== null ? (
              <button className="action-link" onClick={() => filter(null)} type="button">
                <ArrowLeft size={15} />
                {zh ? '显示整卷' : 'Show full paper'}
              </button>
            ) : (
              <p className="fine">
                {zh ? '点上方数字，只看这一类题。' : 'Select a score to filter questions.'}
              </p>
            )}
            {wrong > 0 ? (
              <Link prefetch={false} href={courseUrl(courseId, 'notes-and-mistakes')} className="action-link">
                <BookOpenCheck size={16} />
                {zh ? '去错题本' : 'Review mistakes'}
                <ArrowRight size={14} />
              </Link>
            ) : null}
            <Link prefetch={false} href={courseUrl(courseId, 'planner')} className="action-link">
              {zh ? '复习计划' : 'Study plan'}
              <ArrowRight size={14} />
            </Link>
          </div>
          {focus === 'orange' && (
            <p className="fine review-advice">
              {zh
                ? '这些题没有自动判分，请对照英文参考答案和中文解析自评。'
                : 'These answers have no automatic score. Compare your response with the English and Chinese reference.'}
            </p>
          )}
        </div>
      )}
      <Notice>{error}</Notice>
      <div className="attempt-grid">
        <aside className="panel attempt-map" aria-label={zh ? '答题卡' : 'Question navigator'}>
          <div className="spread">
            <strong>{zh ? '答题卡' : 'Questions'}</strong>
            <span className="fine">
              {answered} / {questions.length}
            </span>
          </div>
          <progress
            className="meter"
            max={questions.length}
            value={answered}
            aria-label={zh ? '答题进度' : 'Progress'}
          />
          <div className="map-buttons">
            {questions.map(({ id }, i) => {
              const state = status(id)
              return (
                <button
                  type="button"
                  key={id}
                  className={'pill ' + state.tone}
                  disabled={busy}
                  aria-current={index === i && review !== 'all' ? 'step' : undefined}
                  aria-label={
                    number(i) + ' · ' + state.label + (flags[id] ? (zh ? ' · 已标记' : ' · Flagged') : '')
                  }
                  onClick={() => go(i)}
                >
                  {i + 1}
                  {flags[id] && <Flag size={11} fill="currentColor" />}
                </button>
              )
            })}
          </div>
          <p className="fine">
            {zh ? '已标记 ' : 'Flagged '}
            {flagged.length} · {zh ? '未作答 ' : 'Unanswered '}
            {skipped}
          </p>
        </aside>
        <div className="stack" ref={sheets}>
          {(review === 'all' ? questions : [item]).map((question, i) => {
            const state = status(question.id)
            if (review === 'all' && focus !== null && state.tone !== focus) return null
            return (
              <article key={question.id} className="panel question-sheet" tabIndex={-1}>
                <div className="spread question-heading">
                  <div className="cluster">
                    <strong>{number(review === 'all' ? i : index)}</strong>
                    <span className={'pill ' + state.tone}>{state.label}</span>
                    <span className="fine">
                      {question.question_type === 'mcq'
                        ? zh
                          ? '选择题'
                          : 'Multiple choice'
                        : zh
                          ? '简答题'
                          : 'Short answer'}
                    </span>
                  </div>
                  {review ? (
                    flags[question.id] && <Flag size={17} color="var(--orange)" />
                  ) : (
                    <div className="cluster">
                      <Tool
                        label={zh ? '标记题目' : 'Flag question'}
                        aria-pressed={!!flags[item.id]}
                        onClick={flag}
                        disabled={busy}
                      >
                        <Flag size={17} />
                      </Tool>
                      <Tool
                        label={zh ? '收藏题目' : 'Save question'}
                        aria-pressed={favorites[item.id]}
                        disabled={saving}
                        onClick={favorite}
                      >
                        <Bookmark size={17} fill={favorites[item.id] ? 'currentColor' : 'none'} />
                      </Tool>
                      <Tool
                        label={zh ? '清除本题答案' : 'Clear answer'}
                        disabled={busy || !answers[item.id]}
                        onClick={() => answer('')}
                      >
                        <Eraser size={17} />
                      </Tool>
                    </div>
                  )}
                </div>
                <Question
                  question={question}
                  answer={answers[question.id]}
                  grade={byId.get(question.id)}
                  edit={review ? undefined : { courseId, onAnswer: answer, busy, setBusy }}
                />
              </article>
            )
          })}
          {review !== 'all' && (
            <div className="spread">
              <Button disabled={busy || index === 0} onClick={() => go(index - 1)}>
                <ChevronLeft size={16} />
                {zh ? '上一题' : 'Previous'}
              </Button>
              {index === questions.length - 1 && !review ? (
                <Button disabled={busy || !answered} onClick={() => setAction('submit')} className="primary">
                  {submitLabel}
                </Button>
              ) : (
                <Button
                  className="primary"
                  disabled={busy || index === questions.length - 1}
                  onClick={() => go(index + 1)}
                >
                  {zh ? '下一题' : 'Next'}
                  <ChevronRight size={16} />
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      {action === 'submit' && (
        <SpendDialog
          title={zh ? '交卷并批改？' : 'Submit for grading?'}
          cost={rates.exam_submit}
          refresh={false}
          label={zh ? '确认交卷' : 'Submit paper'}
          detail={
            <div className="submit-check">
              <p>
                {zh
                  ? '已答 ' + answered + ' 题，未答 ' + skipped + ' 题。只提交已作答的题目。'
                  : 'Answered ' +
                    answered +
                    ', skipped ' +
                    skipped +
                    '. Only answered questions will be submitted.'}
              </p>
              {(flagged.length > 0 || blanks.length > 0) && (
                <>
                  <p className="fine">
                    {zh
                      ? '点题号返回检查，已写的答案会保留。'
                      : 'Select a number to check your work. Your answers will stay here.'}
                  </p>
                  {questionLinks(flagged, zh ? '已标记' : 'Flagged')}
                  {questionLinks(blanks, zh ? '未作答' : 'Unanswered')}
                </>
              )}
            </div>
          }
          onClose={() => setAction(null)}
          onConfirm={submit}
        />
      )}
      {(action === 'exit' || action === 'reset') && (
        <Confirm
          title={
            action === 'exit'
              ? zh
                ? '退出本次作答？'
                : 'Leave this attempt?'
              : zh
                ? '重置本次作答？'
                : 'Reset attempt?'
          }
          danger
          detail={zh ? '本次未提交的答案和标记会被清除。' : 'Unsaved answers and flags will be discarded.'}
          onClose={() => setAction(null)}
          onConfirm={action === 'exit' ? onClose : reset}
        />
      )}
    </div>
  )
}
