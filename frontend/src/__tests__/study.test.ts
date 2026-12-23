import { describe, it, expect } from 'vitest'
import { parseDeck, start, studyReducer, totals } from '@/features/flashcards/deck'
import { courseView } from '@/lib/navigation'
import { remainingTime } from '@/components/ExamCountdown'
import { fileUrl } from '@/features/resources/files'

describe('study state', () => {
  it('does not shift a saved card index when generation contains corrupt data', () => {
    expect(parseDeck('[null,{"type":"vocab","front":"X","back":"Y"}]')).toEqual([])
    expect(parseDeck('[{"type":"vocab","front":"X","back":"Y"}]')).toHaveLength(1)
    expect(parseDeck('[{"type":"mcq","question":"Q","options":["X","Y"],"answer":"C"}]')).toEqual([])
  })
  it('scores a card once after returning and changing the response', () => {
    const failed = studyReducer(start, { type: 'rate', remembered: false })
    const again = studyReducer(failed, { type: 'previous' })
    const corrected = studyReducer(again, { type: 'rate', remembered: true })
    expect(totals(corrected.marks)).toEqual({ correct: 1, wrong: 0, accuracy: 100 })
    expect(studyReducer(corrected, { type: 'restart' })).toEqual(start)
  })
  it('prevents repeated choices and leaves skipped cards ungraded', () => {
    const attempted = studyReducer(start, { type: 'choose', answer: 'B', choice: 'A' })
    expect(studyReducer(attempted, { type: 'choose', answer: 'B', choice: 'B' })).toEqual(attempted)
    expect(totals(studyReducer(start, { type: 'skip' }).marks).accuracy).toBeNull()
  })
  it('keeps old bookmarks and has a default view', () => {
    expect(courseView('mistakes')).toBe('notes-and-mistakes')
    expect(courseView('quiz')).toBe('quiz')
    expect(courseView('unknown')).toBe('flashcards')
  })
  it('shows no invented exam dates', () => {
    expect(remainingTime('invalid', 0)).toBeNull()
    expect(remainingTime('1970-01-02T01:02:03Z', 0)).toEqual({ days: 1, clock: '01:02:03', ended: false })
    expect(remainingTime('1970-01-01T00:00:00Z', 2)?.ended).toBe(true)
  })
  it('limits external file links to http(s)', () => {
    expect(fileUrl('https://example.com/test')).toBe('https://example.com/test')
    expect(fileUrl('data:text/html,test')).toBeUndefined()
    expect(fileUrl(null)).toBeUndefined()
  })
})
