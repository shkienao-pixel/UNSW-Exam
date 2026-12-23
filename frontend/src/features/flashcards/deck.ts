import type { Output } from '@/lib/types'

export type VocabCard = { type: 'vocab'; front: string; back: string }
export type ChoiceCard = {
  type: 'mcq'
  question: string
  options: string[]
  answer: string
  explanation?: string
}
export type Card = VocabCard | ChoiceCard

export function parseDeck(content: Output['content']): Card[] {
  if (!content) return []
  try {
    const parsed: unknown = JSON.parse(content)
    if (!Array.isArray(parsed)) return []
    // Reject a malformed deck as a whole. Filtering would silently shift saved mistake indices.
    return parsed.every(validCard) ? parsed : []
  } catch {
    return []
  }
}

function validCard(card: unknown): card is Card {
  if (!card || typeof card !== 'object') return false
  const item = card as Record<string, unknown>
  if (item.type === 'vocab') return typeof item.front === 'string' && typeof item.back === 'string'
  return (
    item.type === 'mcq' &&
    typeof item.question === 'string' &&
    Array.isArray(item.options) &&
    item.options.length > 1 &&
    item.options.every((option) => typeof option === 'string') &&
    typeof item.answer === 'string' &&
    /^[A-Z]$/.test(item.answer) &&
    item.answer.charCodeAt(0) - 65 < item.options.length &&
    (item.explanation == null || typeof item.explanation === 'string')
  )
}

const solutionBreak = '\n\n—\n\n'
function choiceSnapshot(card: ChoiceCard) {
  const option = card.options[card.answer.charCodeAt(0) - 65]
  return card.answer + '. ' + option + (card.explanation ? solutionBreak + card.explanation : '')
}
export function savedChoice(text: string) {
  const match = /^([A-Z])\. ([\s\S]+)/.exec(text)
  if (!match) return
  const [option, ...explanation] = match[2].split(solutionBreak)
  return { letter: match[1], option, explanation: explanation.join(solutionBreak) }
}
export function mistakePayload(card: Card, outputId: number, index: number) {
  return {
    output_id: outputId,
    card_index: index,
    card_front: card.type === 'vocab' ? card.front : card.question,
    card_back: card.type === 'vocab' ? card.back : choiceSnapshot(card),
    card_type: card.type,
  }
}

export interface StudyState {
  index: number
  flipped: boolean
  chosen: string | null
  marks: Record<number, boolean>
}

export const start: StudyState = { index: 0, flipped: false, chosen: null, marks: {} }

export type StudyAction =
  | { type: 'flip' | 'skip' | 'previous' | 'restart' }
  | { type: 'rate'; remembered: boolean }
  | { type: 'choose'; choice: string; answer: string }

export function studyReducer(state: StudyState, event: StudyAction): StudyState {
  switch (event.type) {
    case 'restart':
      return start
    case 'flip':
      return { ...state, flipped: !state.flipped }
    case 'choose':
      return state.chosen
        ? state
        : {
            ...state,
            chosen: event.choice,
            marks: { ...state.marks, [state.index]: event.choice === event.answer },
          }
    case 'rate':
      return { ...start, index: state.index + 1, marks: { ...state.marks, [state.index]: event.remembered } }
    case 'previous':
      return state.index > 0 ? { ...start, index: state.index - 1, marks: state.marks } : state
    case 'skip':
      return { ...start, index: state.index + 1, marks: state.marks }
  }
}

export function totals(marks: StudyState['marks']) {
  const answers = Object.values(marks)
  const correct = answers.filter(Boolean).length
  return {
    correct,
    wrong: answers.length - correct,
    accuracy: answers.length ? Math.round((correct / answers.length) * 100) : null,
  }
}
