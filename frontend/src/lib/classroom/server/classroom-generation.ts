import { callLLM } from '../ai/llm'
import { applyOutlineFallbacks, generateSceneOutlinesFromRequirements } from '../generation/outline-generator'
import { generateScene } from '../generation/scene-generator'
import type { AICallFn } from '../generation/pipeline-types'
import { formatTeacherPersonaForPrompt } from '../generation/prompt-formatters'
import { getDefaultAgents } from '../generation/personas'
import type { Scene, Stage } from '../types/stage'
import { resolveModel } from './resolve-model'

export interface GenerateClassroomInput {
  requirement: string
  pdfContent?: { text: string; images: string[] }
  language: 'zh-CN' | 'en-US'
  enableWebSearch: false
  enableImageGeneration: false
  enableVideoGeneration: false
  enableTTS: false
}
export interface ClassroomGenerationProgress {
  step: 'initializing' | 'generating_outlines' | 'generating_scenes' | 'persisting'
  progress: number
  message: string
  scenesGenerated: number
  totalScenes?: number
}
type Options = {
  stageId: string
  onProgress?: (progress: ClassroomGenerationProgress) => Promise<void> | void
}

function author(): AICallFn {
  const { model, modelInfo } = resolveModel()
  return async (system, user) => {
    const result = await callLLM(
      {
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        maxOutputTokens: modelInfo?.outputWindow,
      },
      'generate-classroom',
    )
    return result.text
  }
}

/** The engine has no browser state and no file or database writes. Only the
 * authenticated caller can publish the completed document and its receipt. */
export async function generateClassroom(input: GenerateClassroomInput, { stageId, onProgress }: Options) {
  const { requirement, language } = input
  const scenes: Scene[] = []
  let totalScenes: number | undefined
  const report = (step: ClassroomGenerationProgress['step'], progress: number, message: string) =>
    onProgress?.({ step, progress, message, scenesGenerated: scenes.length, totalScenes })
  await report('initializing', 5, 'Preparing the lesson')
  const aiCall = author()
  const agents = getDefaultAgents()
  await report('generating_outlines', 15, 'Preparing the outline')
  const result = await generateSceneOutlinesFromRequirements(
    { requirement, language },
    input.pdfContent?.text,
    undefined,
    aiCall,
    undefined,
    { teacherContext: formatTeacherPersonaForPrompt(agents) },
  )
  if (!result.success || !result.data?.length) throw new Error('Missing outline')
  const outlines = result.data.map((row) => applyOutlineFallbacks(row))
  totalScenes = outlines.length
  await report('generating_outlines', 30, 'Outline ready')
  const now = Date.now()
  const stage: Stage = {
    id: stageId,
    name: outlines[0].title || requirement.slice(0, 50),
    language,
    style: 'interactive',
    createdAt: now,
    updatedAt: now,
  }
  const allTitles = outlines.map((row) => row.title)
  for (const [i, outline] of outlines.entries()) {
    const previousSpeeches =
      scenes.at(-1)?.actions?.flatMap((a) => (a.type === 'speech' ? [a.text] : [])) ?? []
    const progress = 30 + Math.floor((i / totalScenes) * 60)
    await report(
      'generating_scenes',
      Math.max(31, progress),
      'Preparing section ' + (i + 1) + ' of ' + totalScenes,
    )
    const scene = await generateScene(stageId, outline, aiCall, agents, {
      allTitles,
      pageIndex: i + 1,
      totalPages: totalScenes,
      previousSpeeches,
    })
    if (scene) scenes.push(scene)
    await report(
      'generating_scenes',
      30 + Math.floor(((i + 1) / totalScenes) * 60),
      'Prepared ' + scenes.length + ' of ' + totalScenes + ' sections',
    )
  }
  if (!scenes.length) throw new Error('No scenes were generated')
  await report('persisting', 98, 'Saving the lesson')
  return { stage, scenes }
}
