'use client'
import { useEffect, useState } from 'react'
import { useResource } from '@/hooks/useResource'
import { exam } from '@/lib/http/exam'
import { flashcardMistakes } from '@/lib/http/review'
import { errorMessage } from '@/lib/http/client'
import { subscribeFlashcardMistakesChanged } from '@/lib/ui-sync'
import { applyChange, originOf, type Mistake, type SourceFilter } from './model'

export function useMistakes(courseId?: string) {
  const scope = courseId ?? 'all'
  const papers = useResource(scope, () => (courseId ? exam.listMistakes(courseId) : exam.listAllMistakes()))
  const cards = useResource(scope, () =>
    courseId ? flashcardMistakes.list(courseId) : flashcardMistakes.listAll(),
  )
  const { refresh } = cards
  useEffect(
    () =>
      subscribeFlashcardMistakesChanged(({ courseId: source }) => {
        if (!courseId || courseId === source) void refresh()
      }),
    [courseId, refresh],
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function change(row: Mistake, kind: 'mastered' | 'active' | 'remove') {
    if (busy) return false
    setBusy(true)
    setError('')
    try {
      if ('question_id' in row) {
        if (kind === 'active') return false
        const result = await (kind === 'remove'
          ? exam.deleteMistake(row.question_id)
          : exam.masterMistake(row.question_id))
        if (!result.ok) throw new Error('Update failed')
        papers.mutate((items) => applyChange(items, row, kind))
      } else {
        const result = await (kind === 'remove'
          ? flashcardMistakes.delete(row.course_id, row.id)
          : flashcardMistakes.update(row.course_id, row.id, kind))
        if (!result.ok) throw new Error('Update failed')
        cards.mutate((items) => applyChange(items, row, kind))
      }
      return true
    } catch (e) {
      setError(errorMessage(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  const combined: Mistake[] = [...(papers.data ?? []), ...(cards.data ?? [])]
  combined.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0))
  const groups: Record<SourceFilter, Mistake[]> = {
    combined,
    past_exam: papers.data?.filter((q) => q.source_type === 'past_exam') ?? [],
    mock: papers.data?.filter((q) => q.source_type === 'mock') ?? [],
    flashcard: cards.data?.filter((q) => originOf(q) === 'flashcard') ?? [],
    practice: cards.data?.filter((q) => originOf(q) === 'practice') ?? [],
  }
  return { groups, papers, cards, change, busy, error, clear: () => setError('') }
}
