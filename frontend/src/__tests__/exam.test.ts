import { describe, it, expect } from 'vitest'
import {
  decodeAnswer,
  encodeAnswer,
  initialAttempt,
  questionOptions,
  score,
  submission,
} from '@/features/exams/answers'
import type { ExamQuestion } from '@/lib/types'

const base: ExamQuestion = {
  id: 1,
  course_id: 'vision',
  source_type: 'past_exam',
  question_type: 'mcq',
  question_index: 1,
  question_text: 'Choose one.\nA. Alpha\nB. Beta\nC. Gamma\nD. Delta',
  options: null,
  correct_answer: 'A',
  explanation: null,
  mock_session_id: null,
  artifact_id: 1,
  created_at: '',
  prev_answer: ' A ',
}
describe('exam attempt', () => {
  it('restores previous answers, orders by paper and excludes blanks and stale question IDs', () => {
    const questions = [base, { ...base, id: 2, prev_answer: null }]
    const { answers } = initialAttempt(questions)
    expect(submission(questions, { ...answers, 2: '  ', 3: 'stale' })).toEqual([
      { question_id: 1, user_answer: 'A' },
    ])
  })
  it('extracts the final inline option including multiline text', () => {
    const { choices, prompt } = questionOptions(base)
    expect(choices).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta'])
    expect(prompt).toBe('Choose one.')
    expect(questionOptions({ ...base, question_text: 'unknown' }).missing).toBe(true)
  })
  it('preserves an image only answer and multiline text', () => {
    const url = 'https://files.example.test/answer.png'
    expect(encodeAnswer('', url)).toBe('[IMG:' + url + ']\n')
    expect(decodeAnswer(encodeAnswer('x\ny', url))).toEqual({ text: 'x\ny', imageUrl: url })
    expect(decodeAnswer('text')).toEqual({ text: 'text', imageUrl: null })
  })
  it('does not classify missing or null grades as mistakes', () => {
    const paper = initialAttempt([
      base,
      { ...base, id: 2 },
      { ...base, id: 3 },
      { ...base, id: 4, prev_answer: null },
    ])
    paper.grades = [
      { question_id: 1, is_correct: true, feedback: null },
      { question_id: 2, is_correct: null, feedback: null },
    ]
    expect(score(paper)).toMatchObject({ answered: 3, correct: 1, wrong: 0, skipped: 1, ungraded: 2 })
  })
})
