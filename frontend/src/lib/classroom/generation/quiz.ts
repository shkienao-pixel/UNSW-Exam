import { nanoid } from 'nanoid'
import type { SceneOutline, GeneratedQuizContent } from '@/lib/classroom/types/generation'
import { buildPrompt, PROMPT_IDS } from './prompts'
import { parseJsonResponse } from './json-repair'
import type { QuizQuestion } from '@/lib/classroom/types/stage'
import type { AICallFn } from './pipeline-types'
import { createLogger } from '@/lib/classroom/logger'
const log = createLogger('Generation')

/**
 * Generate quiz content
 */
export async function generateQuizContent(
  outline: SceneOutline,
  aiCall: AICallFn,
): Promise<GeneratedQuizContent | null> {
  const quizConfig = Array.isArray(outline.quizConfig?.questionTypes)
    ? outline.quizConfig
    : {
        questionCount: 3,
        difficulty: 'medium',
        questionTypes: ['single'],
      }

  const prompts = buildPrompt(PROMPT_IDS.QUIZ_CONTENT, {
    title: outline.title,
    description: outline.description,
    keyPoints: (outline.keyPoints || []).map((p, i) => `${i + 1}. ${p}`).join('\n'),
    questionCount: quizConfig.questionCount,
    difficulty: quizConfig.difficulty,
    questionTypes: quizConfig.questionTypes.join(', '),
  })

  if (!prompts) {
    return null
  }

  log.debug(`Generating quiz content for: ${outline.title}`)
  const response = await aiCall(prompts.system, prompts.user)
  const generatedQuestions = parseJsonResponse<QuizQuestion[]>(response)

  if (!generatedQuestions || !Array.isArray(generatedQuestions) || !generatedQuestions.length) {
    log.error(`Failed to parse AI response for: ${outline.title}`)
    return null
  }

  log.debug(`Got ${generatedQuestions.length} questions for: ${outline.title}`)

  // Ensure each question has an ID and normalize options format
  const questions: QuizQuestion[] = generatedQuestions
    .filter((q) => typeof q?.question === 'string' && q.question.trim())
    .map((q) => {
      const isText = q.type === 'short_answer'
      return {
        ...q,
        id: q.id || `q_${nanoid(8)}`,
        options: isText ? undefined : normalizeQuizOptions(q.options),
        answer: isText ? undefined : normalizeQuizAnswer(q as unknown as Record<string, unknown>),
        hasAnswer: isText ? false : true,
      }
    })

  return questions.length ? { questions } : null
}

/**
 * Normalize quiz options from AI response.
 * AI may generate plain strings ["OptionA", "OptionB"] or QuizOption objects.
 * This normalizes to QuizOption[] format: { value: "A", label: "OptionA" }
 */
function normalizeQuizOptions(
  options: unknown[] | undefined,
): { value: string; label: string }[] | undefined {
  if (!options || !Array.isArray(options)) return undefined

  return options.map((opt, index) => {
    const letter = String.fromCharCode(65 + index) // A, B, C, D...

    if (typeof opt === 'string') {
      return { value: letter, label: opt }
    }

    if (typeof opt === 'object' && opt !== null) {
      const obj = opt as Record<string, unknown>
      return {
        value: typeof obj.value === 'string' ? obj.value : letter,
        label: typeof obj.label === 'string' ? obj.label : String(obj.value || obj.text || letter),
      }
    }

    return { value: letter, label: String(opt) }
  })
}

/**
 * Normalize quiz answer from AI response.
 * AI may generate correctAnswer as string or string[], under various field names.
 * This normalizes to string[] format matching option values.
 */
function normalizeQuizAnswer(question: Record<string, unknown>): string[] | undefined {
  // AI might use "correctAnswer", "answer", or "correct_answer"
  const raw =
    question.answer ?? question.correctAnswer ?? (question as Record<string, unknown>).correct_answer
  if (!raw) return undefined

  if (Array.isArray(raw)) {
    return raw.map(String)
  }
  return [String(raw)]
}
