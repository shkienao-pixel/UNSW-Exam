import { useState } from 'react'
import type { AskRequest } from '@/features/windows/Dock'
import type { QuestionSources } from '@/features/sources/selection'

type Draft = { draft: string; file?: File; source: QuestionSources }
const blank: Draft = { draft: '', source: { selection: 'all' } }

// The assistant is scoped to an account. Switching classes keeps unfinished prompts in
// memory. A flashcard or outline opens its own editor, never adopting an older attachment.
export function useComposers(
  courseId: string | undefined,
  request: AskRequest | undefined,
  dismiss: () => void,
) {
  const [byCourse, save] = useState(() => new Map<string, Draft>())
  const [edit, stage] = useState<{ request: AskRequest; value: Draft }>()
  const pending = request && request.courseId === courseId ? request : undefined
  if (edit && edit.request !== pending) stage(undefined)
  const normal = (courseId && byCourse.get(courseId)) || blank
  const current: Draft = pending
    ? edit?.request === pending
      ? edit.value
      : pending.kind === 'file'
        ? { draft: pending.text, source: { selection: `file:${pending.artifactId}`, name: pending.name } }
        : { ...blank, draft: pending.text }
    : normal

  function patch(fields: Partial<Draft>) {
    if (!courseId) return
    if (pending) {
      stage((prev) => ({
        request: pending,
        value: { ...(prev?.request === pending ? prev.value : current), ...fields },
      }))
    } else {
      save((prev) => new Map(prev).set(courseId, { ...(prev.get(courseId) ?? blank), ...fields }))
    }
  }
  function reset() {
    if (pending) {
      stage(undefined)
      dismiss()
    } else patch({ draft: '', file: undefined })
  }
  return { ...current, pending, hasPrevious: !!(normal.draft || normal.file), patch, reset }
}

export type Composer = ReturnType<typeof useComposers>
