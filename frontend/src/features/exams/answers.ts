import type { ExamQuestion, GradeResult } from '@/lib/types'

export type Answers = Record<number, string>
export type Flags = Record<number, boolean>
export interface Attempt {
  questions: ExamQuestion[]
  answers: Answers
  flags: Flags
  grades: GradeResult[]
}

export function encodeAnswer(text: string, imageUrl: string | null) {
  return imageUrl ? '[IMG:' + imageUrl + ']\n' + text : text
}
export function decodeAnswer(value = '') {
  const match = value.match(/^\[IMG:(https?:\/\/[^\]]+)\]\n?([\s\S]*)$/)
  return match ? { text: match[2], imageUrl: match[1] } : { text: value, imageUrl: null }
}

export function initialAttempt(questions: ExamQuestion[]): Attempt {
  const answers: Answers = {}
  for (const q of questions) {
    if (q.prev_answer?.trim()) answers[q.id] = q.prev_answer.trim()
  }
  return { questions, answers, flags: {}, grades: [] }
}

export function submission(questions: ExamQuestion[], answers: Answers) {
  return questions.flatMap(({ id }) => {
    const value = answers[id]?.trim()
    return value ? [{ question_id: id, user_answer: value }] : []
  })
}

export function score({ questions, answers, grades }: Attempt) {
  const byId = new Map(grades.map((g) => [g.question_id, g]))
  const submitted = submission(questions, answers)
  let correct = 0,
    wrong = 0
  for (const { question_id } of submitted) {
    const mark = byId.get(question_id)?.is_correct
    if (mark === true) correct++
    if (mark === false) wrong++
  }
  return {
    byId,
    correct,
    wrong,
    ungraded: submitted.length - correct - wrong,
    answered: submitted.length,
    skipped: questions.length - submitted.length,
  }
}

export function questionOptions(question: Pick<ExamQuestion, 'question_text' | 'options' | 'question_type'>) {
  const direct = (question.options || []).map((item) => String(item).trim())
  const text = question.question_text.replace(/\r\n/g, '\n')
  const labels = [...text.matchAll(/^[ \t]*\(?([A-D])(?:\)[.]?|\.)[ \t]*/gm)]
  const match = labels.map((m) => m[1]).join('') === 'ABCD'
  const parts = match
    ? labels.map((m, i) => text.slice(m.index! + m[0].length, labels[i + 1]?.index).trim())
    : []
  const options = direct.length >= 4 ? direct.slice(0, 4) : parts
  const likely =
    question.question_type === 'mcq' ||
    /\b(which|what)\s+(one\s+of\s+)?the\s+following\b|\bwhich statement\b|\bwhich option\b|\bbest describes?\b|\bbest matches?\b|\bmost likely\b|\b(?:is|are)\s+(?:in)?correct\b/i.test(
      text,
    ) ||
    (/following (algorithm|kernel|filter|matrix|diagram|figure|table)/i.test(text.split('\n')[0]) &&
      /^[^\n]+:\s*\n|^step\s*\d+\s*:/im.test(text))
  const mcq = likely || match
  const full = mcq && options.length >= 4 && options.every(Boolean)
  return {
    prompt: full && match ? text.slice(0, labels[0].index).trim() : text,
    choices: full ? options : [],
    missing: mcq && !full,
  }
}

export function firstLetter(value?: string | null) {
  return (
    value
      ?.trim()
      .toUpperCase()
      .match(/^\(?([A-D])(?:[).:\s]|$)/)?.[1] ?? ''
  )
}

export async function imageData(file: File, zh: boolean) {
  if (!/^image\/(png|jpe?g|gif|webp)$/.test(file.type))
    throw new Error(zh ? '请选择 PNG、JPEG、GIF 或 WebP 图片。' : 'Choose a PNG, JPEG, GIF or WebP image.')
  if (file.size > 10 * 1024 * 1024)
    throw new Error(zh ? '图片需小于 10 MB。' : 'Maximum image size is 10 MB.')
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}
