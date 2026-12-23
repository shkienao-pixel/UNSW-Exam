import type {
  SceneOutline,
  GeneratedInteractiveContent,
  ScientificModel,
} from '@/lib/classroom/types/generation'
import { buildPrompt, PROMPT_IDS } from './prompts'
import { postProcessInteractiveHtml } from './interactive-post-processor'
import { parseJsonResponse } from './json-repair'
import type { AICallFn } from './pipeline-types'
import { createLogger } from '@/lib/classroom/logger'
const log = createLogger('Generation')

/**
 * Generate interactive page content
 * Two AI calls + post-processing:
 * 1. Scientific modeling -> ScientificModel (with fallback)
 * 2. HTML generation with constraints -> post-processed HTML
 */
export async function generateInteractiveContent(
  outline: SceneOutline,
  aiCall: AICallFn,
  language: 'zh-CN' | 'en-US' = 'zh-CN',
): Promise<GeneratedInteractiveContent | null> {
  const config = outline.interactiveConfig!

  // Step 1: Scientific modeling (with fallback on failure)
  let scientificModel: ScientificModel | undefined
  try {
    const modelPrompts = buildPrompt(PROMPT_IDS.INTERACTIVE_SCIENTIFIC_MODEL, {
      subject: config.subject || '',
      conceptName: config.conceptName,
      conceptOverview: config.conceptOverview,
      keyPoints: (outline.keyPoints || []).map((p, i) => `${i + 1}. ${p}`).join('\n'),
      designIdea: config.designIdea,
    })

    if (modelPrompts) {
      log.info(`Step 1: Scientific modeling for: ${outline.title}`)
      const modelResponse = await aiCall(modelPrompts.system, modelPrompts.user)
      const parsed = parseJsonResponse<ScientificModel>(modelResponse)
      if (parsed && parsed.core_formulas) {
        scientificModel = parsed
        log.info(
          `Scientific model: ${parsed.core_formulas.length} formulas, ${parsed.constraints?.length || 0} constraints`,
        )
      }
    }
  } catch (error) {
    log.warn(`Scientific modeling failed, continuing without: ${error}`)
  }

  // Format scientific constraints for HTML generation prompt
  let scientificConstraints = 'No specific scientific constraints available.'
  if (scientificModel) {
    const lines: string[] = []
    if (scientificModel.core_formulas?.length) {
      lines.push(`Core Formulas: ${scientificModel.core_formulas.join('; ')}`)
    }
    if (scientificModel.mechanism?.length) {
      lines.push(`Mechanisms: ${scientificModel.mechanism.join('; ')}`)
    }
    if (scientificModel.constraints?.length) {
      lines.push(`Must Obey: ${scientificModel.constraints.join('; ')}`)
    }
    if (scientificModel.forbidden_errors?.length) {
      lines.push(`Forbidden Errors: ${scientificModel.forbidden_errors.join('; ')}`)
    }
    scientificConstraints = lines.join('\n')
  }

  // Step 2: HTML generation
  const htmlPrompts = buildPrompt(PROMPT_IDS.INTERACTIVE_HTML, {
    conceptName: config.conceptName,
    subject: config.subject || '',
    conceptOverview: config.conceptOverview,
    keyPoints: (outline.keyPoints || []).map((p, i) => `${i + 1}. ${p}`).join('\n'),
    scientificConstraints,
    designIdea: config.designIdea,
    language,
  })

  if (!htmlPrompts) {
    log.error(`Failed to build HTML prompt for: ${outline.title}`)
    return null
  }

  log.info(`Step 2: Generating HTML for: ${outline.title}`)
  const htmlResponse = await aiCall(htmlPrompts.system, htmlPrompts.user)
  // Extract HTML from response
  const rawHtml = extractHtml(htmlResponse)
  if (!rawHtml) {
    log.error(`Failed to extract HTML from response for: ${outline.title}`)
    return null
  }

  // Step 3: Post-process HTML (LaTeX delimiter conversion + KaTeX injection)
  const processedHtml = postProcessInteractiveHtml(rawHtml)
  log.info(`Post-processed HTML (${processedHtml.length} chars) for: ${outline.title}`)

  return {
    html: processedHtml,
    scientificModel,
  }
}
/**
 * Extract HTML document from AI response.
 * Tries to find <!DOCTYPE html>...</html> first, then falls back to code block extraction.
 */
function extractHtml(response: string): string | null {
  // Strategy 1: Find complete HTML document
  const doctypeStart = response.indexOf('<!DOCTYPE html>')
  const htmlTagStart = response.indexOf('<html')
  const start = doctypeStart !== -1 ? doctypeStart : htmlTagStart

  if (start !== -1) {
    const htmlEnd = response.lastIndexOf('</html>')
    if (htmlEnd !== -1) {
      return response.substring(start, htmlEnd + 7)
    }
  }

  // Strategy 2: Extract from code block
  const codeBlockMatch = response.match(/```(?:html)?\s*([\s\S]*?)```/)
  if (codeBlockMatch) {
    const content = codeBlockMatch[1].trim()
    if (content.includes('<html') || content.includes('<!DOCTYPE')) {
      return content
    }
  }

  // Strategy 3: If response itself looks like HTML
  const trimmed = response.trim()
  if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
    return trimmed
  }

  log.error('Could not extract HTML from response')

  return null
}
