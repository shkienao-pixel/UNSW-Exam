import { durableAnswer } from '@/lib/attachments'
import type { ExamQuestion, GradeResult } from '@/lib/types'
import type { Answers, Flags } from './answers'

export type PaperId = string | number
export function draftKey(user: string, course: string, id: PaperId) {
  return 'exam:attempt:v1:' + JSON.stringify([user, course, typeof id, id])
}

type Draft = {
  ids: number[]
  index: number
  answers: Answers
  flags: Flags
  requestId?: string
}

export function hasDraft(key: string) {
  try {
    return !!sessionStorage.getItem(key)
  } catch {
    return false
  }
}

/** Never write the question bank, correct answers or grades into browser storage. */
export function storeDraft(key: string, value: Draft | null) {
  try {
    if (value) {
      const answers = Object.fromEntries(
        Object.entries(value.answers).map(([id, answer]) => [id, durableAnswer(answer)]),
      )
      sessionStorage.setItem(key, JSON.stringify({ ...value, answers }))
    } else sessionStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

export function readDraft(key: string, questions: ExamQuestion[]): Draft | null {
  try {
    const value: Draft | null = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (
      !value ||
      !Array.isArray(value.ids) ||
      value.ids.length !== questions.length ||
      questions.some((q, i) => q.id !== value.ids[i]) ||
      !Number.isInteger(value.index) ||
      value.index < 0 ||
      value.index >= questions.length ||
      !value.answers ||
      !value.flags
    )
      return null
    if (value.requestId && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.requestId)) return null
    const answers: Answers = {},
      flags: Flags = {}
    for (const { id } of questions) {
      const answer = value.answers[id]
      if (typeof answer === 'string') answers[id] = answer
      if (value.flags[id] === true) flags[id] = true
    }
    return { ids: value.ids, index: value.index, answers, flags, requestId: value.requestId || undefined }
  } catch {
    return null
  }
}

export function completeReceipt(results: GradeResult[] | undefined, items: { question_id: number }[]) {
  if (!Array.isArray(results) || results.length !== items.length || !items.length) return false
  const ids = new Set(results.map((r) => r?.question_id))
  return items.every(({ question_id }) => ids.has(question_id))
}
