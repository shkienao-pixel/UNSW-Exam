import { afterEach, expect, test, vi } from 'vitest'
import { parseModelString } from '@/lib/classroom/ai/providers'
import { PROVIDERS } from '@/lib/classroom/ai/catalog'
import { resolveModel } from '@/lib/classroom/server/resolve-model'
import { providerSettings } from '@/lib/classroom/server/provider-config'
import { callLLM } from '@/lib/classroom/ai/llm'
import { generateScene } from '@/lib/classroom/generation/scene-generator'
import { studioLesson } from '@/features/classroom/studioLesson'
import type { SceneOutline } from '@/lib/classroom/types/generation'
import type { Stage } from '@/lib/classroom/types/stage'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

test('provider names work with both separators and nested model IDs stay intact', () => {
  for (const providerId of Object.keys(PROVIDERS)) {
    for (const separator of [':', '/'])
      expect(parseModelString(providerId + separator + 'org/id:v1')).toEqual({
        providerId,
        modelId: 'org/id:v1',
      })
  }
  expect(parseModelString('gpt-4o-mini')).toEqual({ providerId: 'openai', modelId: 'gpt-4o-mini' })
  expect(parseModelString('some-org/my-model')).toEqual({
    providerId: 'openai',
    modelId: 'some-org/my-model',
  })
  expect(() => parseModelString('google/')).toThrow()
  expect(() => parseModelString('unsupported:model')).toThrow()
})

test('server environment takes priority over provider defaults without losing a proxy', () => {
  vi.stubEnv('GOOGLE_API_KEY', 'env-key')
  vi.stubEnv('GOOGLE_BASE_URL', '')
  expect(
    providerSettings('google', {
      google: { apiKey: 'file-key', baseUrl: 'http://127.0.0.1:1/model', proxy: 'http://127.0.0.1:1/' },
    }),
  ).toEqual({ apiKey: 'env-key', baseUrl: 'http://127.0.0.1:1/model', proxy: 'http://127.0.0.1:1/' })
})

test('the default classroom model reaches a mocked SDK transport without its provider prefix', async () => {
  vi.stubEnv('DEFAULT_MODEL', '')
  vi.stubEnv('OPENAI_API_KEY', 'example-key')
  vi.stubEnv('OPENAI_BASE_URL', 'http://127.0.0.1:1/v1')
  const fetch = vi.fn(async () =>
    Response.json({
      id: 'reply',
      created: 1700000000,
      object: 'chat.completion',
      model: 'gpt-4o-mini',
      choices: [{ index: 0, message: { role: 'assistant', content: 'An outline' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 },
    }),
  )
  vi.stubGlobal('fetch', fetch)
  const { model } = resolveModel()
  const reply = await callLLM({ model, prompt: 'example', maxRetries: 0 }, 'test')
  expect(reply.text).toBe('An outline')
  expect(fetch).toHaveBeenCalledWith(
    'http://127.0.0.1:1/v1/chat/completions',
    expect.objectContaining({ body: expect.stringContaining('"model":"gpt-4o-mini"') }),
  )
})

const outline: SceneOutline = {
  id: 'part',
  title: 'Filters',
  type: 'pbl',
  order: 1,
  keyPoints: ['Calculate gradients'],
  description: 'Filter a small image',
  language: 'en-US',
}
const context = { allTitles: ['Filters'], pageIndex: 1, totalPages: 1, previousSpeeches: [] }
test('project briefs yield readable objectives instead of disappearing from a lesson', async () => {
  const scene = await generateScene(
    'demo',
    {
      ...outline,
      pblConfig: {
        projectTopic: 'Lab',
        projectDescription: 'Filter an image',
        targetSkills: ['Select a filter', 'Calculate gradients'],
        language: 'en-US',
      },
    },
    async () => '[{"type":"text","content":"Try this project."}]',
    [],
    context,
  )
  if (!scene) throw new Error('Missing project')
  const lesson = studioLesson(
    { id: 'demo', stage: { id: 'demo', name: 'Lab' } as Stage, scenes: [scene] },
    'demo',
  )
  expect(lesson.scenes[0]).toMatchObject({
    type: 'slide',
    content: { heading: 'Lab', bullets: ['Select a filter', 'Calculate gradients'] },
  })
})
test('empty or malformed quiz items cannot be published as a completed section', async () => {
  for (const malformed of ['[]', '[null,{}]', '[{"question":"   "}]']) {
    expect(
      await generateScene('demo', { ...outline, type: 'quiz' }, async () => malformed, [], context),
    ).toBeNull()
  }
})
