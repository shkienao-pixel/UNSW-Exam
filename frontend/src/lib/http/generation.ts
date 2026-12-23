import { req, request, apiUrl, ApiError } from './client'
import { readEvents } from './events'
import type { Output, AskResponse, ExplainImageResponse } from '../types'

export type StreamEvent =
  | { type: 'status'; phase: 'filtering' | 'generating' }
  | { type: 'token'; text: string }
  | {
      type: 'done'
      answer: string
      sources: AskResponse['sources']
      image_url: string | null
      model_used: string
    }
  | { type: 'error'; message: string; code?: string }

export const generate = {
  ask: (
    courseId: string,
    question: string,
    scope_set_id?: number,
    imageFile?: File,
    contextMode: 'all' | 'revision' | 'materials' = 'all',
    signal?: AbortSignal,
    artifactId?: number,
  ) => {
    const base = '/courses/' + encodeURIComponent(courseId) + '/generate/'
    if (imageFile) {
      const fd = new FormData()
      fd.append('query_text', question)
      fd.append('course_id', courseId)
      fd.append('image_file', imageFile)
      if (scope_set_id != null) fd.append('scope_set_id', String(scope_set_id))
      fd.append('context_mode', contextMode)
      if (scope_set_id != null || contextMode !== 'all') fd.append('require_context', 'true')
      return req<AskResponse>(base + 'ask-image' + (artifactId == null ? '' : '/file/' + artifactId), {
        method: 'POST',
        body: fd,
        signal,
      })
    }
    if (artifactId != null) throw new Error('File questions require the stream endpoint')
    return req<AskResponse>(base + 'ask', {
      method: 'POST',
      body: JSON.stringify({
        question,
        scope_set_id,
        context_mode: contextMode,
        ...(scope_set_id != null || contextMode !== 'all' ? { require_context: true } : {}),
      }),
      signal,
    })
  },
  askStream: async function* (
    courseId: string,
    question: string,
    scope_set_id?: number,
    contextMode: 'all' | 'revision' | 'materials' = 'all',
    signal?: AbortSignal,
    history?: Array<{ role: string; content: string }>,
    courseName?: string,
    artifactId?: number,
  ): AsyncGenerator<StreamEvent> {
    const suffix = artifactId == null ? '/stream' : '/file/' + artifactId + '/stream'
    const response = await request(
      apiUrl('/courses/' + encodeURIComponent(courseId) + '/generate/ask' + suffix),
      {
        method: 'POST',
        body: JSON.stringify({
          question,
          scope_set_id,
          context_mode: contextMode,
          ...(scope_set_id != null || contextMode !== 'all' ? { require_context: true } : {}),
          history: history ?? [],
          course_name: courseName ?? '',
        }),
        signal,
      },
    )
    yield* readEvents(response)
  },

  explainWithImage: (question: string, answer: string) =>
    req<ExplainImageResponse>('/generate/explain-with-image', {
      method: 'POST',
      body: JSON.stringify({ question, answer }),
    }),
}

export async function translateTexts(
  courseId: string,
  texts: string[],
  target_lang: 'zh' | 'en' = 'zh',
  signal?: AbortSignal,
): Promise<string[]> {
  if (!texts.length) return []
  const path = courseId.startsWith('studio:')
    ? '/studio/jobs/' + encodeURIComponent(courseId.slice(7)) + '/translate'
    : '/courses/' + encodeURIComponent(courseId) + '/generate/translate'
  const result = await req<{ translations?: unknown }>(path, {
    method: 'POST',
    signal,
    body: JSON.stringify({ texts, target_lang }),
  })
  return validateTranslations(result, texts)
}

export function validateTranslations(result: { translations?: unknown }, texts: string[]): string[] {
  const output = result?.translations
  if (
    !Array.isArray(output) ||
    output.length !== texts.length ||
    output.some((text, i) => typeof text !== 'string' || (texts[i].trim() && !text.trim()))
  ) {
    throw new ApiError(502, { detail: 'TRANSLATION_UNAVAILABLE' })
  }
  return output
}

export const outputs = {
  list: (courseId: string, outputType?: string) =>
    req<Output[]>(`/courses/${courseId}/outputs${outputType ? `?output_type=${outputType}` : ''}`),
  get: (courseId: string, outputId: number) => req<Output>(`/courses/${courseId}/outputs/${outputId}`),
  delete: (courseId: string, outputId: number) =>
    req<{ ok: boolean }>(`/courses/${courseId}/outputs/${outputId}`, { method: 'DELETE' }),
}
