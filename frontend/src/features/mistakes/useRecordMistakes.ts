'use client'

import { useRef, useState } from 'react'
import { useLang } from '@/lib/i18n'
import { useAuth } from '@/lib/auth-context'
import { emitFlashcardMistakesChanged } from '@/lib/ui-sync'
import { flashcardMistakes } from '@/lib/http/review'
import { errorMessage } from '@/lib/http/client'
import { useWorkspace } from '@/features/workspace/Workspace'
import { sessionKey } from '@/lib/session'
import type { FlashcardMistake, Output } from '@/lib/types'
import { mistakePayload, type Card } from '@/features/flashcards/deck'
import { pendingMarks, saveIntent } from './pendingMarks'

type Failure = { passed: boolean; reason?: string }

// Each player owns its queue. A failed write can only be retried from the same, authenticated set.
export function useRecordMistakes(
  courseId: string,
  output: Output | undefined,
  kind: 'flashcards' | 'quiz',
  cards: Card[],
) {
  const { guest } = useWorkspace()
  const { user } = useAuth()
  const zh = useLang().lang === 'zh'
  const key =
    !guest && user && output
      ? 'exam:pending-mark:v1:' + JSON.stringify([user.id, courseId, kind, output.id, output.created_at])
      : null
  const [errors, setErrors] = useState<Record<number, Failure>>(() =>
    Object.fromEntries(pendingMarks(key, cards.length).map(({ index, passed }) => [index, { passed }])),
  )
  const [saving, setSaving] = useState(0)
  const [message, setMessage] = useState('')
  const latest = useRef(0)
  const pending = useRef(new Map<number, Promise<void>>())
  const saved = useRef(new Map<number, FlashcardMistake>())
  const lookup = useRef<Promise<void> | null>(null)
  // Misses upsert immediately. A correct response needs a lookup only when the
  // previous status is unknown. Preserve any saves completed during that lookup.
  function loadRecords(outputId: number) {
    if (!lookup.current)
      lookup.current = flashcardMistakes
        .list(courseId, 'all')
        .then((rows) => {
          for (const row of rows) {
            if (
              row.output_id === outputId &&
              row.course_id === courseId &&
              !saved.current.has(row.card_index)
            )
              saved.current.set(row.card_index, row)
          }
        })
        .catch((error) => {
          lookup.current = null
          throw error
        })
    return lookup.current
  }
  function clearMessage() {
    latest.current++
    setMessage('')
  }
  function mark(index: number, passed: boolean) {
    const card = cards[index]
    const session = key && sessionKey()
    if (!session || !card || !output) return
    const intent = { index, passed, revision: crypto.randomUUID() }
    saveIntent(key, cards.length, intent)
    setErrors((prev) => {
      const next = { ...prev }
      delete next[index]
      return next
    })
    setSaving((n) => n + 1)
    const event = ++latest.current
    setMessage('')
    const task = (pending.current.get(index) ?? Promise.resolve())
      .then(async () => {
        if (sessionKey() !== session) return
        if (passed) {
          if (!saved.current.has(index)) await loadRecords(output.id)
          if (sessionKey() !== session) return
          const row = saved.current.get(index)
          if (row && row.mistake_status !== 'mastered') {
            const result = await flashcardMistakes.update(courseId, row.id, 'mastered')
            if (!result.ok) throw new Error(zh ? '未能保存掌握状态' : 'Could not save progress')
            saved.current.set(index, { ...row, mistake_status: 'mastered' })
            if (event === latest.current) setMessage(zh ? '已标记为掌握' : 'Marked as mastered')
            emitFlashcardMistakesChanged({ courseId })
          }
        } else {
          const payload = mistakePayload(card, output.id, index)
          const created = await flashcardMistakes.add(courseId, {
            ...payload,
            card_type: kind === 'quiz' ? 'practice_mcq' : payload.card_type,
          })
          if (!created?.id) throw new Error(zh ? '未能保存错题' : 'Could not save this mistake')
          saved.current.set(index, created)
          if (event === latest.current) setMessage(zh ? '已加入错题本' : 'Saved to mistakes')
          emitFlashcardMistakesChanged({ courseId })
        }
        saveIntent(key, cards.length, intent, true)
      })
      .catch((e) => {
        // A network failure may have lost only the acknowledgement.
        saved.current.delete(index)
        lookup.current = null
        if (pending.current.get(index) !== task) return
        setErrors((prev) => ({ ...prev, [index]: { passed, reason: errorMessage(e) } }))
      })
      .finally(() => {
        setSaving((n) => n - 1)
        if (pending.current.get(index) === task) pending.current.delete(index)
      })
    pending.current.set(index, task)
  }
  const indices = Object.keys(errors).map(Number)
  const index = indices[0]
  const first = errors[index]
  const label = kind === 'quiz' ? (zh ? '题' : 'Question') : zh ? '张闪卡' : 'Card'
  const error = first
    ? {
        index,
        message:
          (zh
            ? '第 ' + (index + 1) + ' ' + label + '的复习记录未同步。'
            : label + ' ' + (index + 1) + ' has unsaved progress. ') + (first.reason ?? ''),
        retry: () => mark(index, first.passed),
      }
    : null
  return {
    mark,
    error,
    clearMessage,
    saving: saving > 0,
    message: saving ? (zh ? '正在同步…' : 'Saving…') : message,
  }
}
