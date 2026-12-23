import { afterEach, it, expect, vi } from 'vitest'
import { draftKey, readDraft, storeDraft, completeReceipt } from '@/features/exams/draft'
import type { ExamQuestion } from '@/lib/types'
const paper = [{ id: 1 }, { id: 2 }] as ExamQuestion[]
const value = {
  ids: [1, 2],
  index: 1,
  answers: { 1: 'A', 2: 'A sample', 99: 'not in this paper' },
  flags: { 1: true, 99: true },
}
afterEach(() => vi.unstubAllGlobals())
it('never applies an answer to a different owner, paper, course or question order', () => {
  const cache = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => cache.get(key),
    setItem: (k: string, v: string) => cache.set(k, v),
    removeItem: (k: string) => cache.delete(k),
  })
  const key = draftKey('one', 'courses', 1)
  expect(storeDraft(key, value)).toBe(true)
  expect(readDraft(key, paper)).toMatchObject({
    index: 1,
    answers: { 1: 'A', 2: 'A sample' },
    flags: { 1: true },
  })
  expect(readDraft(key, paper)?.answers[99]).toBeUndefined()
  for (const other of [
    draftKey('two', 'courses', 1),
    draftKey('one', 'courses', '1'),
    draftKey('one', 'new', 1),
  ])
    expect(readDraft(other, paper)).toBeNull()
  expect(readDraft(key, [...paper].reverse())).toBeNull()
  storeDraft(key, { ...value, index: -1 })
  expect(readDraft(key, paper)).toBeNull()
  storeDraft(key, { ...value, requestId: 'not-a-uuid' })
  expect(readDraft(key, paper)).toBeNull()
  storeDraft(key, null)
  expect(cache.size).toBe(0)
})
it('degrades safely without tab storage', () => {
  vi.stubGlobal('sessionStorage', undefined)
  expect(storeDraft('key', value)).toBe(false)
  expect(readDraft('key', paper)).toBeNull()
})
it('rejects empty, partial and unrelated grade responses', () => {
  const mark = { question_id: 1, is_correct: true, feedback: 'Correct' }
  expect(completeReceipt([], [])).toBe(false)
  expect(completeReceipt([mark], [mark, { question_id: 2 }])).toBe(false)
  expect(completeReceipt([mark], [{ question_id: 2 }])).toBe(false)
  expect(completeReceipt([mark], [mark])).toBe(true)
})
