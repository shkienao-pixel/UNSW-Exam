'use client'
import { useState, useRef } from 'react'
import { ExternalLink, RotateCcw, ArrowRight, Check, X, ListRestart } from 'lucide-react'
import { Generated } from '@/features/outputs/Generated'
import { useLang } from '@/lib/i18n'
import type { Output } from '@/lib/types'
import { useRecordMistakes } from '@/features/mistakes/useRecordMistakes'
import { useWorkspace } from '@/features/workspace/Workspace'
import { useAuth } from '@/lib/auth-context'
import { courseUrl } from '@/lib/navigation'
import Link from 'next/link'
import { parsePractice, readRound, storeRound, freshRound, type PracticeRound } from './practiceSet'
import { Blank, Button, Notice } from '@/design/ui'
import { sourceLink, citationPage } from '@/features/resources/files'
import { labQuestions } from '@/features/sample/questions'
import { SampleReader } from '@/features/sample/SampleReader'
import { AnswerPair, ChoiceAnswer, StudyText } from '@/features/bilingual/AnswerPair'
import { TranslatablePanel } from './Translation'

function SetView({ output, courseId }: { output?: Output; courseId: string }) {
  const zh = useLang().lang === 'zh'
  const { user, role } = useAuth()
  const key =
    output && user && role !== 'guest'
      ? 'exam:practice:v1:' + JSON.stringify([user.id, courseId, output.id, output.created_at])
      : null
  const [{ questions, sources }] = useState(() =>
    output ? parsePractice(output.content) : { questions: labQuestions, sources: [] },
  )
  const [{ indices, answers }, set] = useState(() => readRound(key, questions))
  const summary = useRef<HTMLDivElement>(null)
  const [cards] = useState(() => questions.map((q) => ({ ...q, type: 'mcq' as const })))
  const { mark, error, message, clearMessage, saving } = useRecordMistakes(courseId, output, 'quiz', cards)
  const syncError = (
    <Notice>
      {error && (
        <>
          <span>{error.message}</span>{' '}
          <button type="button" className="action-link" onClick={error.retry}>
            {zh ? '重试保存' : 'Retry save'}
          </button>
        </>
      )}
    </Notice>
  )
  const count = Object.keys(answers).length
  const missed = indices.filter((i) => answers[i] && answers[i] !== questions[i].answer)
  const complete = count === indices.length
  const subset = indices.length < questions.length
  const next = indices.find((i) => !answers[i])
  function update(round: PracticeRound) {
    storeRound(key, round)
    set(round)
  }
  function reset(onlyMissed = false) {
    clearMessage()
    update(onlyMissed ? { indices: missed, answers: {} } : freshRound(questions))
    summary.current?.focus({ preventScroll: true })
    summary.current?.parentElement?.scrollIntoView({
      block: 'start',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }
  if (!questions.length) return <Blank title={zh ? '没有可显示的问题' : 'No questions available'} />
  return (
    <div className="stack practice-set">
      <div className={'spread panel quiz-score' + (complete ? ' complete' : '')} ref={summary} tabIndex={-1}>
        <div className="practice-count">
          <span aria-live="polite">
            {subset && (zh ? '错题重练 · ' : 'Retry · ')}
            {zh ? '已答 ' : 'Answered '}
            {count} / {indices.length} · {zh ? '正确 ' : 'Correct '}
            {count - missed.length}
          </span>
          {message && !error && (
            <small role="status" className="fine">
              {message}
            </small>
          )}
        </div>
        <div className="cluster">
          {count > 0 && next != null && (
            <Button
              className="small tinted"
              onClick={() => {
                const node = document.getElementById('practice-question-' + next)
                node?.focus({ preventScroll: true })
                node?.scrollIntoView({ block: 'start' })
              }}
            >
              {zh ? '下一道未答' : 'Next unanswered'}
            </Button>
          )}
          <Button className="small" onClick={() => reset()}>
            <RotateCcw size={15} />
            {subset ? (zh ? '全部重练' : 'Restart all') : zh ? '重新练习' : 'Restart'}
          </Button>
        </div>
      </div>
      {error && !indices.includes(error.index) && syncError}
      {indices.map((i, k) => {
        const q = questions[i]
        const answer = answers[i]
        const source = sources.find((s) => s.artifact_id === q.source_artifact_id)
        const page = source && /\.pdf$/i.test(source.file_name) ? citationPage(q.source_page) : undefined
        return (
          <article
            className="panel inset question-body stack"
            key={i}
            id={'practice-question-' + i}
            tabIndex={-1}
          >
            <h3 className={output ? undefined : 'sample-question'}>
              {output ? (
                <>
                  {k + 1}. {q.question}
                </>
              ) : (
                <>
                  <span>{k + 1}.</span>
                  <StudyText text={q.question} />
                </>
              )}
            </h3>
            <div className="choices">
              {q.options.map((option, j) => {
                const label = String.fromCharCode(65 + j)
                return (
                  <button
                    type="button"
                    key={j}
                    className={
                      !answer ? '' : label === q.answer ? 'correct' : answer === label ? 'wrong' : ''
                    }
                    disabled={!!answer}
                    onClick={() => {
                      if (answer) return
                      update({ indices, answers: { ...answers, [i]: label } })
                      mark(i, label === q.answer)
                    }}
                  >
                    <b>{label}</b>
                    {output ? <span>{option}</span> : <StudyText text={option} />}
                    {answer &&
                      (label === q.answer ? (
                        <Check size={17} aria-hidden />
                      ) : answer === label ? (
                        <X size={17} aria-hidden />
                      ) : null)}
                  </button>
                )
              })}
            </div>
            {answer && (
              <>
                <Notice tone={answer === q.answer ? 'success' : 'warning'}>
                  <strong>
                    {answer === q.answer ? (zh ? '回答正确' : 'Correct') : zh ? '正确答案' : 'Correct answer'}
                  </strong>
                  <ChoiceAnswer
                    courseId={courseId}
                    letter={q.answer}
                    option={q.options[q.answer.charCodeAt(0) - 65]}
                  />
                  {q.explanation && <AnswerPair courseId={courseId} text={q.explanation} />}
                </Notice>
                <div className="cluster">
                  {!output && <SampleReader courseId={courseId} page={q.source_page} />}
                  {(source ? [source] : sources.slice(0, 3)).map(
                    (s) =>
                      sourceLink(courseId, s, page) && (
                        <a
                          className="action-link"
                          key={s.artifact_id}
                          rel="noopener noreferrer"
                          target="_blank"
                          href={sourceLink(courseId, s, page)}
                        >
                          {page && <strong>{zh ? '第 ' + page + ' 页' : 'p. ' + page}</strong>}
                          {s.file_name}
                          <ExternalLink size={15} />
                        </a>
                      ),
                  )}
                </div>
              </>
            )}
            {error?.index === i && syncError}
            {output && <TranslatablePanel texts={[q.question, ...q.options]} courseId={courseId} />}
          </article>
        )
      })}
      {complete && (
        <div className="panel inset spread round-actions">
          <div>
            <h3>
              {missed.length
                ? zh
                  ? '还有 ' + missed.length + ' 题没掌握'
                  : missed.length + ' to review'
                : zh
                  ? '这一轮全对！'
                  : 'All correct!'}
            </h3>
            <p className="fine">
              {zh
                ? '本轮答对 ' + (count - missed.length) + ' / ' + count + ' 题。重练不消耗积分。'
                : count - missed.length + ' / ' + count + ' correct. Retrying is free.'}
            </p>
          </div>
          <div className="cluster">
            {missed.length > 0 && (
              <Button className="primary" onClick={() => reset(true)}>
                <ListRestart size={16} />
                {zh ? '只练错题' : 'Retry missed'}
              </Button>
            )}
            {!output ? (
              <Link
                className={missed.length ? 'btn tinted' : 'btn primary'}
                href={courseUrl(courseId, 'planner')}
                prefetch={false}
              >
                {zh ? '查看复习清单' : 'Review checklist'}
                <ArrowRight size={16} />
              </Link>
            ) : saving ? (
              <span className="fine" role="status">
                {zh ? '正在同步…' : 'Saving…'}
              </span>
            ) : (
              !error && (
                <Link
                  prefetch={false}
                  className={missed.length ? 'btn tinted' : 'btn primary'}
                  href={courseUrl(courseId, missed.length ? 'notes-and-mistakes' : 'quiz')}
                >
                  {missed.length ? (zh ? '去错题本' : 'All mistakes') : zh ? '练习真题' : 'Past papers'}
                  <ArrowRight size={16} />
                </Link>
              )
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default function Practice({ courseId }: { courseId: string }) {
  const { guest } = useWorkspace()
  if (guest) return <SetView courseId={courseId} />
  return (
    <Generated kind="quiz" courseId={courseId}>
      {(output) => <SetView courseId={courseId} output={output} />}
    </Generated>
  )
}
