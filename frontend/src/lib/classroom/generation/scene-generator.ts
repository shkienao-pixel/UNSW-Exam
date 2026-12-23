import type { SceneOutline } from '../types/generation'
import type { AICallFn, AgentInfo, SceneGenerationContext } from './pipeline-types'
import { generateSceneActions } from './actions'
import { generateInteractiveContent } from './interactive'
import { project } from './project'
import { generateQuizContent } from './quiz'
import { generateSlideContent } from './slide'
import { buildCompleteScene } from './scene-builder'

function generateContent(outline: SceneOutline, aiCall: AICallFn, agents: AgentInfo[]) {
  switch (outline.type) {
    case 'slide':
      return generateSlideContent(outline, aiCall, agents)
    case 'interactive':
      return generateInteractiveContent(outline, aiCall, outline.language)
    case 'quiz':
      return generateQuizContent(outline, aiCall)
    case 'pbl':
      return project(outline)
  }
}

export async function generateScene(
  stageId: string,
  outline: SceneOutline,
  aiCall: AICallFn,
  agents: AgentInfo[],
  context: SceneGenerationContext,
) {
  const content = await generateContent(outline, aiCall, agents)
  if (!content) return null
  const actions = await generateSceneActions(outline, content, aiCall, context, agents)
  return buildCompleteScene(outline, content, actions, stageId)
}
