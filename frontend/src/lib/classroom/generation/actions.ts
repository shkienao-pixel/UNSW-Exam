import { nanoid } from 'nanoid'
import type {
  SceneOutline,
  GeneratedSlideContent,
  GeneratedQuizContent,
  GeneratedInteractiveContent,
  GeneratedPBLContent,
} from '@/lib/classroom/types/generation'
import { buildPrompt, PROMPT_IDS } from './prompts'
import { parseActionsFromStructuredOutput } from './action-parser'
import { buildCourseContext, formatAgentsForPrompt } from './prompt-formatters'
import type { PPTElement } from '@/lib/classroom/types/slides'
import type { QuizQuestion } from '@/lib/classroom/types/stage'
import type { Action } from '@/lib/classroom/types/action'
import type { AgentInfo, SceneGenerationContext, AICallFn } from './pipeline-types'
import { createLogger } from '@/lib/classroom/logger'
const log = createLogger('Generation')

/**
 * Step 3.2: Generate Actions based on content and script
 */
export async function generateSceneActions(
  outline: SceneOutline,
  content: GeneratedSlideContent | GeneratedQuizContent | GeneratedInteractiveContent | GeneratedPBLContent,
  aiCall: AICallFn,
  ctx?: SceneGenerationContext,
  agents?: AgentInfo[],
  userProfile?: string,
): Promise<Action[]> {
  const agentsText = formatAgentsForPrompt(agents)

  if (outline.type === 'slide' && 'elements' in content) {
    // Format element list for AI to select from
    const elementsText = formatElementsForPrompt(content.elements)

    const prompts = buildPrompt(PROMPT_IDS.SLIDE_ACTIONS, {
      title: outline.title,
      keyPoints: (outline.keyPoints || []).map((p, i) => `${i + 1}. ${p}`).join('\n'),
      description: outline.description,
      elements: elementsText,
      courseContext: buildCourseContext(ctx),
      agents: agentsText,
      userProfile: userProfile || '',
    })

    if (!prompts) {
      return generateDefaultSlideActions(outline, content.elements)
    }

    const response = await aiCall(prompts.system, prompts.user)
    const actions = parseActionsFromStructuredOutput(response, outline.type)

    if (actions.length > 0) {
      // Validate and fill in Action IDs
      return processActions(actions, content.elements, agents)
    }

    return generateDefaultSlideActions(outline, content.elements)
  }

  if (outline.type === 'quiz' && 'questions' in content) {
    // Format question list for AI reference
    const questionsText = formatQuestionsForPrompt(content.questions)

    const prompts = buildPrompt(PROMPT_IDS.QUIZ_ACTIONS, {
      title: outline.title,
      keyPoints: (outline.keyPoints || []).map((p, i) => `${i + 1}. ${p}`).join('\n'),
      description: outline.description,
      questions: questionsText,
      courseContext: buildCourseContext(ctx),
      agents: agentsText,
    })

    if (!prompts) {
      return generateDefaultQuizActions(outline)
    }

    const response = await aiCall(prompts.system, prompts.user)
    const actions = parseActionsFromStructuredOutput(response, outline.type)

    if (actions.length > 0) {
      return processActions(actions, [], agents)
    }

    return generateDefaultQuizActions(outline)
  }

  if (outline.type === 'interactive' && 'html' in content) {
    const config = outline.interactiveConfig
    const agentsText = formatAgentsForPrompt(agents)
    const prompts = buildPrompt(PROMPT_IDS.INTERACTIVE_ACTIONS, {
      title: outline.title,
      keyPoints: (outline.keyPoints || []).map((p, i) => `${i + 1}. ${p}`).join('\n'),
      description: outline.description,
      conceptName: config?.conceptName || outline.title,
      designIdea: config?.designIdea || '',
      courseContext: buildCourseContext(ctx),
      agents: agentsText,
    })

    if (!prompts) {
      return generateDefaultInteractiveActions(outline)
    }

    const response = await aiCall(prompts.system, prompts.user)
    const actions = parseActionsFromStructuredOutput(response, outline.type)

    if (actions.length > 0) {
      return processActions(actions, [], agents)
    }

    return generateDefaultInteractiveActions(outline)
  }

  if (outline.type === 'pbl' && 'projectConfig' in content) {
    const pblConfig = outline.pblConfig
    const agentsText = formatAgentsForPrompt(agents)
    const prompts = buildPrompt(PROMPT_IDS.PBL_ACTIONS, {
      title: outline.title,
      keyPoints: (outline.keyPoints || []).map((p, i) => `${i + 1}. ${p}`).join('\n'),
      description: outline.description,
      projectTopic: pblConfig?.projectTopic || outline.title,
      projectDescription: pblConfig?.projectDescription || outline.description,
      courseContext: buildCourseContext(ctx),
      agents: agentsText,
    })

    if (!prompts) {
      return generateDefaultPBLActions(outline)
    }

    const response = await aiCall(prompts.system, prompts.user)
    const actions = parseActionsFromStructuredOutput(response, outline.type)

    if (actions.length > 0) {
      return processActions(actions, [], agents)
    }

    return generateDefaultPBLActions(outline)
  }

  return []
}

/**
 * Generate default PBL Actions (fallback)
 */
function generateDefaultPBLActions(outline: SceneOutline): Action[] {
  return [
    {
      id: `action_${nanoid(8)}`,
      type: 'speech',
      title: 'PBL 项目介绍',
      text:
        outline.language === 'en-US'
          ? 'Read the project brief. Use the checklist to plan your first step.'
          : '先看项目目标，再对照任务清单，选出第一步。',
    },
  ]
}

/**
 * Format element list for AI to select elementId
 */
function formatElementsForPrompt(elements: PPTElement[]): string {
  return elements
    .map((el) => {
      let summary = ''
      if (el.type === 'text' && 'content' in el) {
        // Extract text content summary (strip HTML tags)
        const textContent = ((el.content as string) || '').replace(/<[^>]*>/g, '').substring(0, 50)
        summary = `Content summary: "${textContent}${textContent.length >= 50 ? '...' : ''}"`
      } else if (el.type === 'chart' && 'chartType' in el) {
        summary = `Chart type: ${el.chartType}`
      } else if (el.type === 'image') {
        summary = 'Image element'
      } else if (el.type === 'shape' && 'shapeName' in el) {
        summary = `Shape: ${el.shapeName || 'unknown'}`
      } else if (el.type === 'latex' && 'latex' in el) {
        summary = `Formula: ${((el.latex as string) || '').substring(0, 30)}`
      } else {
        summary = `${el.type} element`
      }
      return `- id: "${el.id}", type: "${el.type}", ${summary}`
    })
    .join('\n')
}

/**
 * Format question list for AI reference
 */
function formatQuestionsForPrompt(questions: QuizQuestion[]): string {
  return questions
    .map((q, i) => {
      const optionsText = q.options ? `Options: ${q.options.join(', ')}` : ''
      return `Q${i + 1} (${q.type}): ${q.question}\n${optionsText}`
    })
    .join('\n\n')
}

/**
 * Process and validate Actions
 */
function processActions(actions: Action[], elements: PPTElement[], agents?: AgentInfo[]): Action[] {
  const elementIds = new Set(elements.map((el) => el.id))
  const agentIds = new Set(agents?.map((a) => a.id) || [])
  const studentAgents = agents?.filter((a) => a.role === 'student') || []
  const nonTeacherAgents = agents?.filter((a) => a.role !== 'teacher') || []

  return actions.map((action) => {
    // Ensure each action has an ID
    const processedAction: Action = {
      ...action,
      id: action.id || `action_${nanoid(8)}`,
    }

    // Validate spotlight elementId
    if (processedAction.type === 'spotlight') {
      const spotlightAction = processedAction
      if (!spotlightAction.elementId || !elementIds.has(spotlightAction.elementId)) {
        // If elementId is invalid, try selecting the first element
        if (elements.length > 0) {
          spotlightAction.elementId = elements[0].id
          log.warn(`Invalid elementId, falling back to first element: ${spotlightAction.elementId}`)
        }
      }
    }

    // Validate/fill discussion agentId
    if (processedAction.type === 'discussion' && agents && agents.length > 0) {
      if (processedAction.agentId && agentIds.has(processedAction.agentId)) {
        // agentId valid — keep it
      } else {
        // agentId missing or invalid — pick a random student, or non-teacher, or skip
        const pool = studentAgents.length > 0 ? studentAgents : nonTeacherAgents
        if (pool.length > 0) {
          const picked = pool[Math.floor(Math.random() * pool.length)]
          log.warn(
            `Discussion agentId "${processedAction.agentId || '(none)'}" invalid, assigned: ${picked.id} (${picked.name})`,
          )
          processedAction.agentId = picked.id
        }
      }
    }

    return processedAction
  })
}

/**
 * Generate default slide Actions (fallback)
 */
function generateDefaultSlideActions(outline: SceneOutline, elements: PPTElement[]): Action[] {
  const actions: Action[] = []

  // Add spotlight for text elements
  const textElements = elements.filter((el) => el.type === 'text')
  if (textElements.length > 0) {
    actions.push({
      id: `action_${nanoid(8)}`,
      type: 'spotlight',
      title: '聚焦重点',
      elementId: textElements[0].id,
    })
  }

  // Add opening speech based on key points
  const speechText = outline.keyPoints?.length
    ? outline.keyPoints.join('。') + '。'
    : outline.description || outline.title
  actions.push({
    id: `action_${nanoid(8)}`,
    type: 'speech',
    title: '场景讲解',
    text: speechText,
  })

  return actions
}

/**
 * Generate default quiz Actions (fallback)
 */
function generateDefaultQuizActions(_outline: SceneOutline): Action[] {
  return [
    {
      id: `action_${nanoid(8)}`,
      type: 'speech',
      title: '测验引导',
      text: '现在让我们来做一个小测验，检验一下学习成果。',
    },
  ]
}

/**
 * Generate default interactive Actions (fallback)
 */
function generateDefaultInteractiveActions(_outline: SceneOutline): Action[] {
  return [
    {
      id: `action_${nanoid(8)}`,
      type: 'speech',
      title: '交互引导',
      text: '现在让我们通过交互式可视化来探索这个概念。请尝试操作页面中的元素，观察变化。',
    },
  ]
}
