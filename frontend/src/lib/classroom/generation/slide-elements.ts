import katex from 'katex'
import type { PdfImage, ImageMapping } from '@/lib/classroom/types/generation'
import type { GeneratedSlideData } from './pipeline-types'
import { createLogger } from '@/lib/classroom/logger'
const log = createLogger('Generation')

/**
 * Check if a string looks like an image ID (e.g., "img_1", "img_2")
 * rather than a base64 data URL or actual URL
 *
 * This function distinguishes between:
 * - Image IDs: "img_1", "img_2", etc. → returns true
 * - Base64 data URLs: "data:image/..." → returns false
 * - HTTP URLs: "http://...", "https://..." → returns false
 * - Relative paths: "/images/..." → returns false
 */
function isImageIdReference(value: string): boolean {
  if (!value) return false
  // Exclude real URLs and paths
  if (value.startsWith('data:')) return false
  if (value.startsWith('http://') || value.startsWith('https://')) return false
  if (value.startsWith('/')) return false // Relative paths
  // Match image ID format: img_1, img_2, etc.
  return /^img_\d+$/i.test(value)
}

/**
 * Check if a string looks like a generated image/video ID (e.g., "gen_img_1", "gen_img_xK8f2mQ")
 * These are placeholders for AI-generated media, not PDF-extracted images.
 */
function isGeneratedImageId(value: string): boolean {
  if (!value) return false
  return /^gen_(img|vid)_[\w-]+$/i.test(value)
}

/**
 * Resolve image ID references in src field to actual base64 URLs
 *
 * AI generates: { type: "image", src: "img_1", ... }
 * This function replaces: { type: "image", src: "data:image/png;base64,...", ... }
 *
 * Design rationale (Plan B):
 * - Simpler: AI only needs to know one field (src)
 * - Consistent: Generated JSON structure matches final PPTImageElement
 * - Intuitive: src is the image source, first as ID then as actual URL
 * - Less prompt complexity: No need to explain imageId vs src distinction
 */
export function resolveImageIds(
  elements: GeneratedSlideData['elements'],
  imageMapping?: ImageMapping,
  generatedMediaMapping?: ImageMapping,
): GeneratedSlideData['elements'] {
  return elements
    .map((el) => {
      if (el.type === 'image') {
        if (!('src' in el)) {
          log.warn(`Image element missing src, removing element`)
          return null // Remove invalid image elements
        }
        const src = el.src as string

        // If src is an image ID reference, replace with actual URL
        if (isImageIdReference(src)) {
          if (!imageMapping || !imageMapping[src]) {
            log.warn(`No mapping for image ID: ${src}, removing element`)
            return null // Remove invalid image elements
          }
          log.debug(`Resolved image ID "${src}" to base64 URL`)
          return { ...el, src: imageMapping[src] }
        }

        // Generated image reference — keep as placeholder for async backfill
        if (isGeneratedImageId(src)) {
          if (generatedMediaMapping && generatedMediaMapping[src]) {
            log.debug(`Resolved generated image ID "${src}" to URL`)
            return { ...el, src: generatedMediaMapping[src] }
          }
          // Keep element with placeholder ID — frontend renders skeleton
          log.debug(`Keeping generated image placeholder: ${src}`)
          return el
        }
      }

      if (el.type === 'video') {
        if (!('src' in el)) {
          log.warn(`Video element missing src, removing element`)
          return null
        }
        const src = el.src as string
        if (isGeneratedImageId(src)) {
          if (generatedMediaMapping && generatedMediaMapping[src]) {
            log.debug(`Resolved generated video ID "${src}" to URL`)
            return { ...el, src: generatedMediaMapping[src] }
          }
          // Keep element with placeholder ID — frontend renders skeleton
          log.debug(`Keeping generated video placeholder: ${src}`)
          return el
        }
      }

      return el
    })
    .filter((el): el is NonNullable<typeof el> => el !== null)
}

/**
 * Fix elements with missing required fields
 * Adds default values for fields that AI might not have generated correctly
 */
export function fixElementDefaults(
  elements: GeneratedSlideData['elements'],
  assignedImages?: PdfImage[],
): GeneratedSlideData['elements'] {
  return elements.map((el) => {
    // Fix line elements
    if (el.type === 'line') {
      const lineEl = el as Record<string, unknown>

      // Ensure points field exists with default values
      if (!lineEl.points || !Array.isArray(lineEl.points) || lineEl.points.length !== 2) {
        log.warn(`Line element missing points, adding defaults`)
        lineEl.points = ['', ''] as [string, string] // Default: no markers on either end
      }

      // Ensure start/end exist
      if (!lineEl.start || !Array.isArray(lineEl.start)) {
        lineEl.start = [el.left ?? 0, el.top ?? 0]
      }
      if (!lineEl.end || !Array.isArray(lineEl.end)) {
        lineEl.end = [(el.left ?? 0) + (el.width ?? 100), (el.top ?? 0) + (el.height ?? 0)]
      }

      // Ensure style exists
      if (!lineEl.style) {
        lineEl.style = 'solid'
      }

      // Ensure color exists
      if (!lineEl.color) {
        lineEl.color = '#333333'
      }

      return lineEl as typeof el
    }

    // Fix text elements
    if (el.type === 'text') {
      const textEl = el as Record<string, unknown>

      if (!textEl.defaultFontName) {
        textEl.defaultFontName = 'Microsoft YaHei'
      }
      if (!textEl.defaultColor) {
        textEl.defaultColor = '#333333'
      }
      if (!textEl.content) {
        textEl.content = ''
      }

      return textEl as typeof el
    }

    // Fix image elements
    if (el.type === 'image') {
      const imageEl = el as Record<string, unknown>

      if (imageEl.fixedRatio === undefined) {
        imageEl.fixedRatio = true
      }

      // Correct dimensions using known aspect ratio (src is still img_id at this point)
      if (assignedImages && typeof imageEl.src === 'string') {
        const imgMeta = assignedImages.find((img) => img.id === imageEl.src)
        if (imgMeta?.width && imgMeta?.height) {
          const knownRatio = imgMeta.width / imgMeta.height
          const curW = (el.width || 400) as number
          const curH = (el.height || 300) as number
          if (Math.abs(curW / curH - knownRatio) / knownRatio > 0.1) {
            // Keep width, correct height
            const newH = Math.round(curW / knownRatio)
            if (newH > 462) {
              // canvas 562.5 - margins 50×2
              const newW = Math.round(462 * knownRatio)
              imageEl.width = newW
              imageEl.height = 462
            } else {
              imageEl.height = newH
            }
          }
        }
      }

      return imageEl as typeof el
    }

    // Fix shape elements
    if (el.type === 'shape') {
      const shapeEl = el as Record<string, unknown>

      if (!shapeEl.viewBox) {
        shapeEl.viewBox = `0 0 ${el.width ?? 100} ${el.height ?? 100}`
      }
      if (!shapeEl.path) {
        // Default to rectangle
        const w = el.width ?? 100
        const h = el.height ?? 100
        shapeEl.path = `M0 0 L${w} 0 L${w} ${h} L0 ${h} Z`
      }
      if (!shapeEl.fill) {
        shapeEl.fill = '#5b9bd5'
      }
      if (shapeEl.fixedRatio === undefined) {
        shapeEl.fixedRatio = false
      }

      return shapeEl as typeof el
    }

    return el
  })
}

/**
 * Process LaTeX elements: render latex string to HTML using KaTeX.
 * Fills in html and fixedRatio fields.
 * Elements that fail conversion are removed.
 */
export function processLatexElements(
  elements: GeneratedSlideData['elements'],
): GeneratedSlideData['elements'] {
  return elements
    .map((el) => {
      if (el.type !== 'latex') return el

      const latexStr = el.latex as string | undefined
      if (!latexStr) {
        log.warn('Latex element missing latex string, removing')
        return null
      }

      try {
        const html = katex.renderToString(latexStr, {
          throwOnError: false,
          displayMode: true,
          output: 'html',
        })

        return {
          ...el,
          html,
          fixedRatio: true,
        }
      } catch (err) {
        log.warn(`Failed to render latex "${latexStr}":`, err)
        return null
      }
    })
    .filter((el): el is NonNullable<typeof el> => el !== null)
}
