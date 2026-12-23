'use client'
import { useRef, useState } from 'react'
import { Check, ImagePlus, X, ZoomIn } from 'lucide-react'
import { Button, Dialog, Notice, Tool } from '@/design/ui'
import { useStudyImage } from '@/hooks/useStudyImage'
import { exam } from '@/lib/http/exam'
import { errorMessage } from '@/lib/http/client'
import { AnswerPair, ChoiceAnswer } from '@/features/bilingual/AnswerPair'
import { TranslatablePanel } from './Translation'
import { EnglishCount } from '@/features/bilingual/EnglishCount'
import { useLang } from '@/lib/i18n'
import type { ExamQuestion, GradeResult } from '@/lib/types'
import { decodeAnswer, encodeAnswer, firstLetter, imageData, questionOptions } from './answers'

interface FigureProps {
  src: string
  title: string
  questionId?: number
}

export function Figure(props: FigureProps) {
  return <Picture key={props.src} {...props} />
}

function Picture({ src, title, questionId }: FigureProps) {
  const [big, setBig] = useState(false)
  const { url, version, unavailable, fallback } = useStudyImage(src, questionId)
  return (
    <>
      {fallback || (
        <button type="button" className="question-figure" aria-label={title} onClick={() => setBig(true)}>
          <img key={version} src={url} loading="lazy" alt={title} onError={unavailable} />
          <ZoomIn size={20} />
        </button>
      )}
      {big && (
        <Dialog width={1120} title={title} className="image-dialog" onClose={() => setBig(false)}>
          {fallback || <img key={version} src={url} alt={title} onError={unavailable} />}
        </Dialog>
      )}
    </>
  )
}

function WrittenAnswer({
  value,
  courseId,
  onAnswer,
  busy,
  setBusy,
}: {
  value: string
  courseId: string
  onAnswer: (next: string) => void
  busy: boolean
  setBusy: (value: boolean) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const { text, imageUrl } = decodeAnswer(value)
  const zh = useLang().lang === 'zh'
  async function upload(file?: File) {
    if (!file || busy) return
    setBusy(true)
    setError('')
    try {
      const data = await imageData(file, zh)
      const { url } = await exam.uploadAnswerImage(courseId, data, file.type)
      onAnswer(encodeAnswer(text, url))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="stack">
      <textarea
        className="control"
        rows={6}
        disabled={busy}
        value={text}
        aria-label={zh ? '你的答案' : 'Your answer'}
        placeholder={zh ? '输入答案，或粘贴一张解题图片…' : 'Type your answer or paste an image…'}
        onChange={(e) => onAnswer(encodeAnswer(e.target.value, imageUrl))}
        onPaste={(e) => {
          const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'))
          if (file) {
            e.preventDefault()
            void upload(file)
          }
        }}
      />
      {imageUrl && (
        <div className="cluster">
          <Figure src={imageUrl} title={zh ? '图片答案' : 'Image answer'} />
          <Tool label={zh ? '移除图片' : 'Remove image'} onClick={() => onAnswer(text)} disabled={busy}>
            <X size={18} />
          </Tool>
        </div>
      )}
      <input
        hidden
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={(e) => {
          void upload(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <div className="cluster">
        <Button className="small" busy={busy} onClick={() => input.current?.click()}>
          <ImagePlus size={16} />
          {imageUrl ? (zh ? '更换图片' : 'Replace image') : zh ? '上传图片' : 'Add image'}
        </Button>
        <EnglishCount text={text} />
        <span className="fine">{zh ? '可上传手写过程，最大 10 MB。' : 'One image, up to 10 MB.'}</span>
      </div>
      <Notice>{error}</Notice>
    </div>
  )
}

interface Props {
  question: ExamQuestion
  answer?: string
  grade?: GradeResult
  edit?: {
    courseId: string
    onAnswer: (answer: string) => void
    busy: boolean
    setBusy: (busy: boolean) => void
  }
}

export function Question({ question, answer = '', grade, edit }: Props) {
  const zh = useLang().lang === 'zh'
  const { prompt, choices, missing } = questionOptions(question)
  const selected = firstLetter(answer)
  const correct = firstLetter(question.correct_answer)
  const { text, imageUrl } = decodeAnswer(answer)
  return (
    <div className="question-body stack">
      <h2>{prompt}</h2>
      {question.page_image_url ? (
        <Figure
          title={zh ? '查看原题图片' : 'View question image'}
          questionId={question.id}
          src={question.page_image_url}
        />
      ) : question.has_visual ? (
        <Notice tone="warning">
          {zh ? '原题包含图表，暂时无法显示。' : 'A figure is missing from the source.'}
        </Notice>
      ) : null}
      {missing && (
        <Notice tone="warning">
          {zh
            ? '选项未完整提取。请参考原题，在下方填写答案。'
            : 'Some options are missing. Refer to the original and type your answer.'}
        </Notice>
      )}
      {!!choices.length && (
        <div className="choices">
          {choices.map((opt, index) => {
            const letter = String.fromCharCode(65 + index)
            const chosen = letter === selected
            const mark = edit
              ? chosen
                ? 'selected'
                : ''
              : letter === correct
                ? 'correct'
                : chosen && correct
                  ? 'wrong'
                  : chosen
                    ? 'selected'
                    : ''
            return (
              <button
                type="button"
                key={index}
                disabled={!edit || edit.busy}
                aria-pressed={chosen}
                className={mark}
                onClick={() => edit?.onAnswer(letter)}
              >
                <b>{letter}</b>
                <span>{opt.replace(/^[A-D][.)]\s+/, '')}</span>
                {mark === 'correct' ? <Check size={17} /> : mark === 'wrong' ? <X size={17} /> : null}
              </button>
            )
          })}
        </div>
      )}
      <TranslatablePanel courseId={question.course_id} texts={[prompt, ...choices]} />
      {edit && !choices.length && <WrittenAnswer value={answer} {...edit} />}
      {!edit && (
        <div className="review-notes">
          <div>
            <h3>{zh ? '你的答案' : 'Your answer'}</h3>
            {text || (!imageUrl && (zh ? '未作答' : 'Not answered'))}
            {imageUrl && <Figure src={imageUrl} title={zh ? '图片答案' : 'Image answer'} />}
          </div>
          <div>
            <h3>{zh ? '参考答案' : 'Reference'}</h3>
            {question.correct_answer ? (
              question.question_type === 'mcq' && correct && choices.length ? (
                <ChoiceAnswer
                  courseId={question.course_id}
                  letter={correct}
                  option={choices[correct.charCodeAt(0) - 65]}
                />
              ) : (
                <AnswerPair courseId={question.course_id} text={question.correct_answer} />
              )
            ) : (
              <span className="fine">No reference answer · 暂无参考答案</span>
            )}
          </div>
          {grade?.feedback && (
            <div>
              <h3>{zh ? '批改意见' : 'Feedback'}</h3>
              <AnswerPair
                courseId={question.course_id}
                text={grade.feedback}
                compact={grade.feedback.length < 100}
              />
            </div>
          )}
          {question.explanation && question.explanation !== grade?.feedback && (
            <div>
              <h3>{zh ? '解析' : 'Explanation'}</h3>
              <AnswerPair courseId={question.course_id} text={question.explanation} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
