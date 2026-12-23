'use client'
import { useState } from 'react'
import { ArrowLeft, Check, CircleCheck, ExternalLink, RotateCcw, X } from 'lucide-react'
import { Button, Blank, PageHead, Notice, Loading } from '@/design/ui'
import { EnglishCount } from '@/features/bilingual/EnglishCount'
import { useLang } from '@/lib/i18n'
import { AnswerPair, ChoiceAnswer } from '@/features/bilingual/AnswerPair'
import { savedChoice } from '@/features/flashcards/deck'
import type { FlashcardMistake } from '@/lib/types'
import { outputs } from '@/lib/http/generation'
import { useResource } from '@/hooks/useResource'
import { firstLetter, questionOptions } from '@/features/exams/answers'
import { Figure, Question } from '@/features/exams/Question'
import { originalChoice } from './originalChoice'
import { TranslatablePanel } from '@/features/exams/Translation'
import { useWorkspace } from '@/features/workspace/Workspace'
import { sourceLink } from '@/features/resources/files'
import { courseUrl } from '@/lib/navigation'
import Link from 'next/link'
import { active, prompt, questionOf, rowId, type Mistake, originOf, sourceNames } from './model'
import type { useMistakes } from './useMistakes'

type Store = ReturnType<typeof useMistakes>
function CardSolution({ row }: { row: FlashcardMistake }) {
  const key = row.card_back.trim()
  // Early MCQ records contained a letter alone. Check the original set, position, prompt
  // and key before attaching a reference. If a set disappeared, never guess the answer.
  const isChoice = row.card_type === 'mcq' || row.card_type === 'practice_mcq'
  const legacy = isChoice && /^[A-Z]$/.test(key) && row.output_id
  const source = useResource(legacy ? row.course_id + ':' + row.output_id : null, () =>
    outputs.get(row.course_id, row.output_id),
  )
  const original = originalChoice(row, source.data)
  const answer =
    (isChoice && savedChoice(key)) ||
    (original && { letter: key, option: original.option, explanation: original.item.explanation })
  if (answer)
    return (
      <>
        <ChoiceAnswer courseId={row.course_id} letter={answer.letter} option={answer.option} />
        {answer.explanation && <AnswerPair courseId={row.course_id} text={answer.explanation} />}
      </>
    )
  return (
    <>
      <AnswerPair courseId={row.course_id} text={row.card_back} />
      {legacy && !source.loading && (
        <p className="fine">Only the answer key was saved. · 原记录只保留了选项字母。</p>
      )}
      {source.error && (
        <button type="button" className="action-link" onClick={source.refresh}>
          Retry · 重试
        </button>
      )}
    </>
  )
}

export function Explanation({ row, answer }: { row: Mistake; answer?: string }) {
  const zh = useLang().lang === 'zh'
  if ('card_back' in row)
    return (
      <div className="review-notes">
        <div>
          <h3>{zh ? '答案' : 'Answer'}</h3>
          <CardSolution row={row} />
        </div>
      </div>
    )
  return (
    <Question
      question={questionOf(row)}
      answer={answer ?? row.user_answer ?? ''}
      grade={
        answer == null
          ? { question_id: row.question_id, feedback: row.feedback ?? null, is_correct: false }
          : undefined
      }
    />
  )
}

function RetryOne({
  row,
  store,
  advance,
  last,
}: {
  row: Mistake
  store: Store
  advance: (correct: boolean) => void
  last: boolean
}) {
  const zh = useLang().lang === 'zh'
  const [revealed, reveal] = useState(false)
  const [response, set] = useState('')
  const [graded, grade] = useState<boolean | null>(null)
  const { visible } = useWorkspace()
  const code = visible.find((c) => c.id === row.course_id)?.code
  const exam = 'question_id' in row ? questionOf(row) : null
  const card = 'card_back' in row ? row : null
  const requested =
    card && (card.card_type === 'mcq' || card.card_type === 'practice_mcq') && card.output_id ? card : null
  const original = useResource(requested ? requested.course_id + ':' + requested.output_id : null, () =>
    outputs.get(requested!.course_id, requested!.output_id),
  )
  const reference = requested ? originalChoice(requested, original.data) : undefined
  const mcq = reference?.item
  const link = reference?.source && sourceLink(row.course_id, reference.source)
  const key = firstLetter(exam?.correct_answer)
  const choice = exam && questionOptions(exam).choices.length && key ? exam : null
  async function assess(won: boolean) {
    if (store.busy) return
    if (won && !(await store.change(row, 'mastered'))) return
    if (choice || mcq) grade(won)
    else advance(won)
  }
  function select(value: string, correct: string) {
    if (revealed || store.busy) return
    set(value)
    reveal(true)
    void assess(value === correct)
  }
  return (
    <article className="panel inset stack">
      <div className="retry-meta">
        <span className="pill">{sourceNames(zh)[originOf(row)]}</span>
        {code}
      </div>
      {original.loading ? (
        <Loading />
      ) : mcq && reference ? (
        <>
          <h2 className="retry-prompt">{mcq.question}</h2>
          <div className="choices">
            {mcq.options.map((option, i) => {
              const letter = String.fromCharCode(65 + i)
              const correct = revealed && letter === mcq.answer
              const wrong = revealed && response === letter && !correct
              return (
                <button
                  type="button"
                  key={letter}
                  disabled={revealed || store.busy}
                  aria-pressed={response === letter}
                  onClick={() => select(letter, mcq.answer)}
                  className={correct ? 'correct' : wrong ? 'wrong' : ''}
                >
                  <b>{letter}</b>
                  <span>{option}</span>
                  {correct ? <Check size={17} /> : wrong ? <X size={17} /> : null}
                </button>
              )
            })}
          </div>
          <TranslatablePanel courseId={row.course_id} texts={[mcq.question, ...mcq.options]} />
          {revealed && (
            <>
              <Notice tone={response === mcq.answer ? 'success' : 'warning'}>
                <strong>{zh ? '正确答案' : 'Correct answer'}</strong>
                <ChoiceAnswer courseId={row.course_id} letter={mcq.answer} option={reference.option} />
                {mcq.explanation && <AnswerPair courseId={row.course_id} text={mcq.explanation} />}
              </Notice>
              {link && (
                <a className="action-link" target="_blank" rel="noopener noreferrer" href={link}>
                  {reference.source?.file_name}
                  <ExternalLink size={15} />
                </a>
              )}
            </>
          )}
        </>
      ) : choice ? (
        <Question
          question={choice}
          answer={response}
          edit={
            revealed
              ? undefined
              : {
                  courseId: choice.course_id,
                  busy: store.busy,
                  setBusy: () => {},
                  onAnswer: (value) => select(value, key),
                }
          }
        />
      ) : (
        <>
          {(!exam || !revealed) && <h2 className="retry-prompt">{prompt(row)}</h2>}
          {!revealed && exam?.page_image_url && (
            <Figure
              questionId={exam.id}
              src={exam.page_image_url}
              title={zh ? '查看原题图片' : 'View question image'}
            />
          )}
          {(!revealed || !exam) && <TranslatablePanel courseId={row.course_id} texts={[prompt(row)]} />}
          {!revealed && requested && (
            <div className="fine">
              {zh
                ? '原选项暂不可用，请先试答，再对照存档。'
                : 'Options unavailable. Try from memory, then check the saved answer.'}{' '}
              {original.error && (
                <button className="action-link" onClick={original.refresh}>
                  {zh ? '重试' : 'Retry'}
                </button>
              )}
            </div>
          )}
          {!revealed && (
            <textarea
              className="control"
              rows={4}
              aria-label={zh ? '作答' : 'Response'}
              value={response}
              onChange={(e) => set(e.target.value)}
              placeholder={
                zh ? '先用英文写一句答案，再和参考答案对照…' : 'Try your answer in English before checking…'
              }
            />
          )}
          {!revealed && <EnglishCount text={response} />}
          {revealed ? (
            <>
              {!exam && response.trim() && (
                <div className="retry-notes">
                  <h3>{zh ? '你的试答' : 'Your attempt'}</h3>
                  {response}
                </div>
              )}
              <Explanation row={row} answer={response} />
            </>
          ) : (
            <Button onClick={() => reveal(true)}>{zh ? '查看答案' : 'Reveal answer'}</Button>
          )}
        </>
      )}
      <Notice>{store.error}</Notice>
      {revealed &&
        (choice || mcq ? (
          <div className="spread">
            <span className="fine">
              {graded === true
                ? zh
                  ? '回答正确，已掌握'
                  : 'Correct · Mastered'
                : graded === false
                  ? zh
                    ? '再复习一次'
                    : 'Keep practising'
                  : ''}
            </span>
            {graded === null ? (
              <Button busy={store.busy} onClick={() => void assess(true)}>
                {zh ? '重试保存' : 'Retry save'}
              </Button>
            ) : (
              <Button className="primary" onClick={() => advance(graded)}>
                {last ? (zh ? '完成' : 'Finish') : zh ? '下一题' : 'Next'}
              </Button>
            )}
          </div>
        ) : (
          <div className="spread">
            <Button disabled={store.busy} onClick={() => void assess(false)}>
              {zh ? '还需复习' : 'Keep practising'}
            </Button>
            <Button className="primary" busy={store.busy} onClick={() => void assess(true)}>
              <Check size={16} />
              {zh ? '已掌握' : 'Mastered'}
            </Button>
          </div>
        ))}
    </article>
  )
}

export function Retry({
  queue: initial,
  store,
  exit,
  courseId,
}: {
  queue: Mistake[]
  store: Store
  exit: () => void
  courseId?: string
}) {
  const [queue, replace] = useState(initial)
  const zh = useLang().lang === 'zh'
  const [results, record] = useState<boolean[]>([])
  const row = queue[results.length]
  const count = results.filter(Boolean).length
  const other = row || count < queue.length ? [] : active(store.groups.combined)
  const back = (
    <Button disabled={store.busy} onClick={exit}>
      <ArrowLeft size={15} />
      {zh ? '返回错题本' : 'Back to mistakes'}
    </Button>
  )
  return (
    <div className="retry-sheet">
      {row ? (
        <>
          <PageHead
            title={zh ? '重练错题' : 'Review mistakes'}
            detail={results.length + 1 + ' / ' + queue.length}
          >
            {back}
          </PageHead>
          <progress className="meter" max={queue.length} value={results.length} />
          <RetryOne
            key={rowId(row)}
            row={row}
            store={store}
            last={results.length + 1 === queue.length}
            advance={(passed) => {
              store.clear()
              record((prev) => [...prev, passed])
            }}
          />
        </>
      ) : (
        <Blank
          icon={CircleCheck}
          title={zh ? '完成本轮练习' : 'Round complete'}
          detail={
            count === queue.length
              ? zh
                ? '本轮 ' + count + ' 题已全部掌握。'
                : count === 1
                  ? 'You mastered this question.'
                  : 'You mastered all ' + count + ' questions in this round.'
              : zh
                ? '已掌握 ' + count + ' 题，还有 ' + (queue.length - count) + ' 题待复习。'
                : count + ' mastered · ' + (queue.length - count) + ' to review'
          }
        >
          <div className="cluster retry-actions">
            {count < queue.length ? (
              <Button
                className="primary"
                onClick={() => {
                  replace(queue.filter((_, i) => !results[i]))
                  record([])
                  store.clear()
                }}
              >
                <RotateCcw size={16} />
                {zh
                  ? '只重练剩余 ' + (queue.length - count) + ' 题'
                  : 'Retry remaining ' + (queue.length - count)}
              </Button>
            ) : other.length ? (
              <Button
                className="primary"
                onClick={() => {
                  replace(other)
                  record([])
                  store.clear()
                }}
              >
                <RotateCcw size={16} />
                {zh
                  ? '再练其他 ' + other.length + ' 道错题'
                  : 'Review ' + other.length + (other.length === 1 ? ' more mistake' : ' more mistakes')}
              </Button>
            ) : null}
            {courseId && (
              <Link
                href={courseUrl(courseId, 'planner')}
                className={count < queue.length || other.length ? 'btn tinted' : 'btn primary'}
              >
                {zh ? '回到复习计划' : 'Study plan'}
              </Link>
            )}
            {back}
          </div>
        </Blank>
      )}
    </div>
  )
}
