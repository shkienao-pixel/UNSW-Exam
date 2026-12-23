import type { AskSource, QuizQuestion } from '@/lib/types'

export type QuizItem = QuizQuestion & { source_artifact_id?: number; source_page?: number }
export function parsePractice(content: string | null): { questions: QuizItem[]; sources: AskSource[] } {
  try {
    const value = JSON.parse(content || '[]')
    const rows = Array.isArray(value) ? value : value.questions
    if (
      Array.isArray(rows) &&
      rows.every(
        (q) =>
          q &&
          typeof q.question === 'string' &&
          typeof q.answer === 'string' &&
          /^[A-Z]$/.test(q.answer) &&
          (q.explanation == null || typeof q.explanation === 'string') &&
          Array.isArray(q.options) &&
          q.options.length > 1 &&
          q.options.length <= 26 &&
          q.answer.charCodeAt(0) - 65 < q.options.length &&
          q.options.every((v: unknown) => typeof v === 'string'),
      )
    ) {
      return { questions: rows, sources: Array.isArray(value.sources) ? value.sources : [] }
    }
  } catch {}
  return { questions: [], sources: [] }
}

export type PracticeRound = { indices: number[]; answers: Record<number, string> }
export function freshRound(questions: QuizItem[]): PracticeRound {
  return { indices: questions.map((_, i) => i), answers: {} }
}

// The bookmark contains only original positions and the student's selected letters.
export function readRound(key: string | null, questions: QuizItem[]): PracticeRound {
  if (key)
    try {
      const saved: PracticeRound = JSON.parse(sessionStorage.getItem(key) || 'null')
      const { indices, answers } = saved
      if (
        Array.isArray(indices) &&
        indices.length &&
        indices.length <= questions.length &&
        indices.every(
          (n, i) => Number.isInteger(n) && n >= 0 && n < questions.length && (i === 0 || n > indices[i - 1]),
        ) &&
        answers &&
        typeof answers === 'object' &&
        !Array.isArray(answers) &&
        Object.entries(answers).every(
          ([n, a]) =>
            String(Number(n)) === n &&
            indices.includes(Number(n)) &&
            typeof a === 'string' &&
            /^[A-Z]$/.test(a) &&
            a.charCodeAt(0) - 65 < questions[Number(n)].options.length,
        )
      )
        return { indices, answers }
    } catch {
      /* The tab may not support session storage. */
    }
  return freshRound(questions)
}
export function storeRound(key: string | null, round: PracticeRound) {
  if (!key) return
  try {
    sessionStorage.setItem(key, JSON.stringify(round))
  } catch {
    /* The current round can still be completed. */
  }
}
