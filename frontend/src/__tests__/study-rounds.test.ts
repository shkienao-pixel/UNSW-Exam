import { afterEach, describe, expect, it, vi } from 'vitest'
import { parsePractice, readRound, storeRound, freshRound } from '@/features/exams/practiceSet'
import { mistakePayload, type ChoiceCard } from '@/features/flashcards/deck'
import { originalChoice } from '@/features/mistakes/originalChoice'
import { pendingMarks, saveIntent } from '@/features/mistakes/pendingMarks'
import { originOf } from '@/features/mistakes/model'
import { lastDeck, keepDeck } from '@/features/workspace/recent'
import type { Output, FlashcardMistake } from '@/lib/types'

const course = 'vision'
const item: ChoiceCard = {
  type: 'mcq',
  question: 'Which direction?',
  options: ['Horizontal', 'Vertical'],
  answer: 'A',
  explanation: 'Across the edge.',
}
const items = [item, { ...item, answer: 'B' }, item]
const missed: FlashcardMistake = {
  id: 4,
  course_id: course,
  user_id: 'a',
  mistake_status: 'active',
  created_at: '',
  ...mistakePayload(item, 22, 2),
}
const deck: Output = {
  id: 22,
  output_type: 'flashcards',
  course_id: course,
  model_used: '',
  scope: 'all',
  status: 'done',
  content: JSON.stringify(items),
  created_at: '',
}
describe('recovering a generated question', () => {
  it('checks the scope, position, question, key and saved option, including legacy letters', () => {
    expect(originalChoice(missed, deck)?.item).toEqual(item)
    expect(originalChoice({ ...missed, card_back: 'A' }, deck)?.option).toBe('Horizontal')
    for (const change of [
      { course_id: 'other' },
      { output_id: 42 },
      { card_index: 1 },
      { card_index: 3 },
      { card_front: 'Where?' },
      { card_back: 'A. North' },
      { card_type: 'practice_mcq' },
    ]) {
      expect(originalChoice({ ...missed, ...change }, deck)).toBeUndefined()
    }
    expect(originalChoice(missed)).toBeUndefined()
  })
  it('recognises a practice question with its own source and never shifts indices', () => {
    const row = { ...missed, card_type: 'practice_mcq' }
    const result: Output = {
      ...deck,
      output_type: 'quiz',
      content: JSON.stringify({
        questions: items.map((q) => ({ ...q, source_artifact_id: 2 })),
        sources: [{ artifact_id: 1 }, { artifact_id: 2 }],
      }),
    }
    expect(originOf(row)).toBe('practice')
    expect(originOf(missed)).toBe('flashcard')
    expect(originalChoice(row, result)?.source?.artifact_id).toBe(2)
    expect(originalChoice(row, { ...result, content: JSON.stringify([null, ...items]) })).toBeUndefined()
    expect(parsePractice(JSON.stringify([{ ...item, answer: 'C' }])).questions).toHaveLength(0)
  })
})
describe('resume a focused round', () => {
  afterEach(() => vi.unstubAllGlobals())
  function memory(which: string) {
    const entries = new Map()
    vi.stubGlobal(which, {
      getItem: (key: string) => entries.get(key),
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    })
    return entries
  }
  it('keeps only the latest pending mark until its own acknowledgement', () => {
    const store = memory('sessionStorage')
    const first = { index: 1, passed: false, revision: 'miss' }
    const latest = { index: 1, passed: true, revision: 'pass' }
    saveIntent('one', 3, first)
    saveIntent('one', 3, latest)
    saveIntent('one', 3, first, true)
    expect(pendingMarks('one', 3)).toEqual([latest])
    expect(pendingMarks('two', 3)).toEqual([])
    expect(pendingMarks('one', 1)).toEqual([])
    saveIntent('one', 3, latest, true)
    expect(store.has('one')).toBe(false)
    store.set('one', JSON.stringify([{ ...first, index: -1 }, { ...latest, passed: 'true' }, null, {}]))
    expect(pendingMarks('one', 3)).toEqual([])
    store.set('one', 'broken')
    expect(pendingMarks('one', 3)).toEqual([])
  })
  it('saves only question indices and selections for practice, with no replay of writes', () => {
    const store = memory('sessionStorage')
    const round = { indices: [0, 2], answers: { 2: 'B' } }
    storeRound('one', round)
    expect(readRound('one', items)).toEqual(round)
    expect(store.get('one')).not.toContain('edge')
    expect(readRound('two', items)).toEqual(freshRound(items))
    for (const bad of [
      { indices: [2, 2] },
      { indices: [0, 4] },
      { answers: { 1: 'A' } },
      { answers: { 2: 'D' } },
      { indices: [] },
    ]) {
      store.set('one', JSON.stringify({ ...round, ...bad }))
      expect(readRound('one', items)).toEqual(freshRound(items))
    }
  })
  it('keeps a focused deck by account, course and original card position', () => {
    memory('localStorage')
    const bookmark = { output: 22, index: 1, total: 5, subset: [1, 4], marks: { 0: false } }
    keepDeck('a', course, bookmark)
    expect(lastDeck('a', course)).toEqual(bookmark)
    expect(lastDeck('b', course)).toBeNull()
    expect(lastDeck('a', 'ml')).toBeNull()
    for (const invalid of [{ index: 2 }, { subset: [4, 1] }, { subset: [1, 5] }, { marks: { 3: false } }]) {
      keepDeck('a', course, { ...bookmark, ...invalid })
      expect(lastDeck('a', course)).toBeNull()
    }
  })
})
