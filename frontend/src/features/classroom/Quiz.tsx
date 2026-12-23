import { AnswerPair, ChoiceAnswer } from '@/features/bilingual/AnswerPair'
import { RotateCcw } from 'lucide-react'
import { Button, Notice } from '@/design/ui'
import { Markdown } from '@/design/Markdown'
import { TranslatablePanel } from '@/features/exams/Translation'
import { useLang } from '@/lib/i18n'
import type { LessonQuestion } from '@/lib/http/classroom'

export type QuizResult = { answers: Record<number, string[]>; submitted: boolean }
function written(question: LessonQuestion) {
  return question.type === 'short_answer' || !question.options?.length
}
function gradable(question: LessonQuestion) {
  return !written(question) && !!question.answer?.length
}
export function correct(question: LessonQuestion, selected: string[] = []) {
  return (
    gradable(question) &&
    selected.length === question.answer?.length &&
    question.answer.every((value) => selected.includes(value))
  )
}

export function Quiz({
  courseId,
  questions,
  result,
  change,
}: {
  courseId?: string
  questions: LessonQuestion[]
  result: QuizResult
  change: (value: QuizResult) => void
}) {
  const zh = useLang().lang === 'zh'
  const { answers, submitted } = result
  const score = questions.filter((q, i) => correct(q, answers[i])).length
  const total = questions.filter(gradable).length
  const touched = Object.values(answers).some((row) => row.some((answer) => !!answer.trim()))
  function set(i: number, response: string[]) {
    if (!submitted) change({ answers: { ...answers, [i]: response }, submitted: false })
  }
  return (
    <div className="stack">
      {questions.map((q, i) => {
        const chosen = answers[i] ?? []
        const multiple = q.type === 'multiple' || (q.answer?.length ?? 0) > 1
        const reference = q.answer?.join(zh ? '、' : ', ')
        return (
          <div className="lesson-question stack" key={q.id || i}>
            <Markdown>{i + 1 + '. ' + q.question}</Markdown>
            {written(q) ? (
              <textarea
                className="control"
                rows={4}
                value={chosen[0] ?? ''}
                readOnly={submitted}
                aria-label={zh ? '第 ' + (i + 1) + ' 题作答' : 'Answer ' + (i + 1)}
                placeholder={
                  zh ? '写下你的思路，再核对参考答案' : 'Write your answer, then compare it with the example.'
                }
                onChange={(e) => set(i, [e.target.value])}
              />
            ) : (
              <>
                {multiple && <span className="fine">{zh ? '可选择多项' : 'Select all that apply'}</span>}
                <div className="choices">
                  {q.options?.map((opt, j) => {
                    const selected = chosen.includes(opt.value)
                    const solution = q.answer?.includes(opt.value)
                    const state =
                      submitted && gradable(q)
                        ? solution
                          ? 'correct'
                          : selected
                            ? 'wrong'
                            : ''
                        : selected
                          ? 'selected'
                          : ''
                    return (
                      <button
                        type="button"
                        key={j}
                        className={state}
                        disabled={submitted}
                        aria-pressed={selected}
                        onClick={() =>
                          set(
                            i,
                            !multiple
                              ? [opt.value]
                              : selected
                                ? chosen.filter((v) => v !== opt.value)
                                : [...chosen, opt.value],
                          )
                        }
                      >
                        <b>{opt.value}</b>
                        <span>{opt.label}</span>
                      </button>
                    )
                  })}
                </div>
              </>
            )}
            {courseId && (
              <TranslatablePanel
                courseId={courseId}
                texts={[q.question, ...(q.options ?? []).map((o) => o.label)]}
              />
            )}
            {submitted && (
              <Notice tone={!gradable(q) ? 'info' : correct(q, chosen) ? 'success' : 'warning'}>
                {reference ? (
                  <>
                    <strong>{zh ? '参考答案 ' : 'Answer '}</strong>
                    {written(q)
                      ? q.answer?.map((text, index) => (
                          <AnswerPair key={index} text={text} courseId={courseId} />
                        ))
                      : q.answer?.map((key) => (
                          <ChoiceAnswer
                            key={key}
                            courseId={courseId}
                            letter={key}
                            option={q.options?.find((opt) => opt.value === key)?.label}
                          />
                        ))}
                  </>
                ) : (
                  <strong>{zh ? '请自行核对思路' : 'Review your reasoning'}</strong>
                )}
                {q.analysis && <AnswerPair text={q.analysis} courseId={courseId} />}
              </Notice>
            )}
          </div>
        )
      })}
      <div className="spread">
        {submitted ? (
          <>
            <b>
              {total
                ? (zh ? '答对 ' : 'Correct ') + score + ' / ' + total
                : zh
                  ? '作答已保留'
                  : 'Your answer is shown above'}
            </b>
            <Button onClick={() => change({ answers: {}, submitted: false })}>
              <RotateCcw size={15} />
              {zh ? '重做' : 'Try again'}
            </Button>
          </>
        ) : (
          <Button
            className="primary"
            disabled={!touched}
            onClick={() => change({ ...result, submitted: true })}
          >
            {zh ? '核对答案' : 'Check answers'}
          </Button>
        )}
      </div>
    </div>
  )
}
