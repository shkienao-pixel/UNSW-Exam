import type { ExamQuestion, StoredMistake, FlashcardMistake } from '@/lib/types'

export type Mistake = StoredMistake | FlashcardMistake
export type Origin = StoredMistake['source_type'] | 'flashcard' | 'practice'
export type SourceFilter = Origin | 'combined'
export type Status = Mistake['mistake_status'] | 'all'
export const origins: Origin[] = ['past_exam', 'mock', 'flashcard', 'practice']
export function originOf(row: Mistake): Origin {
  if ('question_id' in row) return row.source_type
  return row.card_type === 'practice_mcq' ? 'practice' : 'flashcard'
}
export function sourceNames(zh: boolean) {
  return {
    combined: zh ? '全部来源' : 'All sources',
    past_exam: zh ? '真题' : 'Past',
    mock: zh ? '模拟题' : 'Mocks',
    flashcard: zh ? '闪卡' : 'Cards',
    practice: zh ? '练习' : 'Practice',
  }
}
export const rowId = (m: Mistake) => ('question_id' in m ? 'exam-' + m.question_id : 'card-' + m.id)
export const prompt = (m: Mistake) => ('question_id' in m ? m.question_text : m.card_front)
export const active = (items: Mistake[]) => items.filter((m) => m.mistake_status === 'active')
export function questionOf(m: StoredMistake): ExamQuestion {
  return {
    ...m,
    id: m.question_id,
    options: m.options ?? null,
    explanation: m.explanation ?? null,
    artifact_id: null,
    mock_session_id: null,
    question_index: 0,
  }
}
export function applyChange<T extends Mistake>(
  items: T[],
  item: T,
  kind: 'mastered' | 'active' | 'remove',
): T[] {
  return items.flatMap((row) => {
    if (rowId(row) !== rowId(item)) return [row]
    return kind === 'remove' ? [] : [{ ...row, mistake_status: kind }]
  })
}
