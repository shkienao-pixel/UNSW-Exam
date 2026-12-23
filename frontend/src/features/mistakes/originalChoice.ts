import type { FlashcardMistake, Output } from '@/lib/types'
import { parseDeck, savedChoice } from '@/features/flashcards/deck'
import { parsePractice, type QuizItem } from '@/features/exams/practiceSet'

// Older records only retained an answer letter. Never borrow options from a different
// course, output, index or prompt, or use a new key to grade a saved question.
export function originalChoice(row: FlashcardMistake, output?: Output) {
  if (!output || row.course_id !== output.course_id || row.output_id !== output.id) return
  let item: QuizItem | undefined
  let source
  if (row.card_type === 'mcq' && output.output_type === 'flashcards') {
    const card = parseDeck(output.content)[row.card_index]
    if (card?.type === 'mcq') item = card
  } else if (row.card_type === 'practice_mcq' && output.output_type === 'quiz') {
    const { questions, sources } = parsePractice(output.content)
    item = questions[row.card_index]
    const id = item?.source_artifact_id
    if (id != null) source = sources.find((s) => s?.artifact_id === id)
  }
  if (!item || item.question !== row.card_front) return
  const saved = savedChoice(row.card_back.trim())
  if ((saved?.letter ?? row.card_back.trim()) !== item.answer) return
  const option = item.options[item.answer.charCodeAt(0) - 65]
  if (saved && saved.option.trim() !== option.trim()) return
  return { item, option, source }
}
