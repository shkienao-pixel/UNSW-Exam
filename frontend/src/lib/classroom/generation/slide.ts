import { fixElementDefaults, processLatexElements, resolveImageIds } from './slide-elements'
import { nanoid } from 'nanoid'
import { MAX_VISION_IMAGES } from '@/lib/classroom/constants/generation'
import type {
  SceneOutline,
  GeneratedSlideContent,
  PdfImage,
  ImageMapping,
} from '@/lib/classroom/types/generation'
import { buildPrompt, PROMPT_IDS } from './prompts'
import { parseJsonResponse } from './json-repair'
import {
  formatTeacherPersonaForPrompt,
  formatImageDescription,
  formatImagePlaceholder,
} from './prompt-formatters'
import type { PPTElement, SlideBackground } from '@/lib/classroom/types/slides'
import type { AgentInfo, GeneratedSlideData, AICallFn } from './pipeline-types'
import { createLogger } from '@/lib/classroom/logger'
const log = createLogger('Generation')

/**
 * Generate slide content
 */
export async function generateSlideContent(
  outline: SceneOutline,
  aiCall: AICallFn,
  agents: AgentInfo[],
  assignedImages?: PdfImage[],
  imageMapping?: ImageMapping,
  visionEnabled?: boolean,
  generatedMediaMapping?: ImageMapping,
): Promise<GeneratedSlideContent | null> {
  const lang = outline.language || 'zh-CN'

  // Build assigned images description for the prompt
  let assignedImagesText = '无可用图片，禁止插入任何 image 元素'
  let visionImages: Array<{ id: string; src: string }> | undefined

  if (assignedImages && assignedImages.length > 0) {
    if (visionEnabled && imageMapping) {
      // Vision mode: split into vision images and text-only
      const withSrc = assignedImages.filter((img) => imageMapping[img.id])
      const visionSlice = withSrc.slice(0, MAX_VISION_IMAGES)
      const textOnlySlice = withSrc.slice(MAX_VISION_IMAGES)
      const noSrcImages = assignedImages.filter((img) => !imageMapping[img.id])

      const visionDescriptions = visionSlice.map((img) => formatImagePlaceholder(img, lang))
      const textDescriptions = [...textOnlySlice, ...noSrcImages].map((img) =>
        formatImageDescription(img, lang),
      )
      assignedImagesText = [...visionDescriptions, ...textDescriptions].join('\n')

      visionImages = visionSlice.map((img) => ({
        id: img.id,
        src: imageMapping[img.id],
        width: img.width,
        height: img.height,
      }))
    } else {
      assignedImagesText = assignedImages.map((img) => formatImageDescription(img, lang)).join('\n')
    }
  }

  // Add generated media placeholders info (images + videos)
  if (outline.mediaGenerations && outline.mediaGenerations.length > 0) {
    const genImgDescs = outline.mediaGenerations
      .filter((mg) => mg.type === 'image')
      .map((mg) => `- ${mg.elementId}: "${mg.prompt}" (aspect ratio: ${mg.aspectRatio || '16:9'})`)
      .join('\n')
    const genVidDescs = outline.mediaGenerations
      .filter((mg) => mg.type === 'video')
      .map((mg) => `- ${mg.elementId}: "${mg.prompt}" (aspect ratio: ${mg.aspectRatio || '16:9'})`)
      .join('\n')

    const mediaParts: string[] = []
    if (genImgDescs) {
      mediaParts.push(`AI-Generated Images (use these IDs as image element src):\n${genImgDescs}`)
    }
    if (genVidDescs) {
      mediaParts.push(`AI-Generated Videos (use these IDs as video element src):\n${genVidDescs}`)
    }

    if (mediaParts.length > 0) {
      const mediaText = mediaParts.join('\n\n')
      if (assignedImagesText.includes('禁止插入') || assignedImagesText.includes('No images')) {
        assignedImagesText = mediaText
      } else {
        assignedImagesText += `\n\n${mediaText}`
      }
    }
  }

  // Canvas dimensions (matching viewportSize and viewportRatio)
  const canvasWidth = 1000
  const canvasHeight = 562.5

  const teacherContext = formatTeacherPersonaForPrompt(agents)

  const prompts = buildPrompt(PROMPT_IDS.SLIDE_CONTENT, {
    title: outline.title,
    description: outline.description,
    keyPoints: (outline.keyPoints || []).map((p, i) => `${i + 1}. ${p}`).join('\n'),
    elements: '（根据要点自动生成）',
    assignedImages: assignedImagesText,
    canvas_width: canvasWidth,
    canvas_height: canvasHeight,
    teacherContext,
  })

  if (!prompts) {
    return null
  }

  log.debug(`Generating slide content for: ${outline.title}`)
  if (assignedImages && assignedImages.length > 0) {
    log.debug(`Assigned images: ${assignedImages.map((img) => img.id).join(', ')}`)
  }
  if (visionImages && visionImages.length > 0) {
    log.debug(`Vision images: ${visionImages.map((img) => img.id).join(', ')}`)
  }

  const response = await aiCall(prompts.system, prompts.user, visionImages)
  const generatedData = parseJsonResponse<GeneratedSlideData>(response)

  if (!generatedData || !generatedData.elements || !Array.isArray(generatedData.elements)) {
    log.error(`Failed to parse AI response for: ${outline.title}`)
    return null
  }

  log.debug(`Got ${generatedData.elements.length} elements for: ${outline.title}`)

  // Debug: Log image elements before resolution
  const imageElements = generatedData.elements.filter((el) => el.type === 'image')
  if (imageElements.length > 0) {
    log.debug(
      `Image elements before resolution:`,
      imageElements.map((el) => ({
        type: el.type,
        src:
          (el as Record<string, unknown>).src && String((el as Record<string, unknown>).src).substring(0, 50),
      })),
    )
    log.debug(`imageMapping keys:`, imageMapping ? Object.keys(imageMapping).length : '0 keys')
  }

  // Fix elements with missing required fields + aspect ratio correction (while src is still img_id)
  const fixedElements = fixElementDefaults(generatedData.elements, assignedImages)
  log.debug(`After element fixing: ${fixedElements.length} elements`)

  // Process LaTeX elements: render latex string → HTML via KaTeX
  const latexProcessedElements = processLatexElements(fixedElements)
  log.debug(`After LaTeX processing: ${latexProcessedElements.length} elements`)

  // Resolve image_id references to actual URLs
  const resolvedElements = resolveImageIds(latexProcessedElements, imageMapping, generatedMediaMapping)
  log.debug(`After image resolution: ${resolvedElements.length} elements`)

  // Process elements, assign unique IDs
  const processedElements: PPTElement[] = resolvedElements.map((el) => ({
    ...el,
    id: `${el.type}_${nanoid(8)}`,
    rotate: 0,
  })) as PPTElement[]

  // Process background
  let background: SlideBackground | undefined
  if (generatedData.background) {
    if (generatedData.background.type === 'solid' && generatedData.background.color) {
      background = { type: 'solid', color: generatedData.background.color }
    } else if (generatedData.background.type === 'gradient' && generatedData.background.gradient) {
      background = {
        type: 'gradient',
        gradient: generatedData.background.gradient,
      }
    }
  }

  return {
    elements: processedElements,
    background,
    remark: generatedData.remark || outline.description,
  }
}
