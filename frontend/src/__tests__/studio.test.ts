import { afterEach, beforeEach, expect, vi, test } from 'vitest'
import { parseStudioInput, begin, accepted, runLesson, inspectStudio } from '@/server/studio'
import { studioLesson } from '@/features/classroom/studioLesson'
import { correct } from '@/features/classroom/Quiz'

const model = vi.hoisted(() => vi.fn())
vi.mock('@/lib/classroom/ai/llm', () => ({ callLLM: model }))
vi.mock('@/lib/classroom/server/resolve-model', () => ({
  resolveModel: () => ({ model: {}, modelString: 'openai:gpt-4o-mini' }),
}))
const id = 'b506ff0a-e695-4453-b7dc-4465942f5bd9'
const writer = '001bb91c-7d7d-4024-b766-b5260566946f'
const bearer = 'Bearer student'
const send = vi.fn()
const input = parseStudioInput({
  requirement: ' Edge detection ',
  language: 'en-US',
  enableWebSearch: true,
  pdfContent: { text: 'Gradient descent.', images: [] },
})
beforeEach(() => {
  send.mockReset()
  model.mockReset()
  vi.stubGlobal('fetch', send)
  vi.stubEnv('BACKEND_URL', 'https://study.example.test')
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://study.example.test')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

test('authoring input allows text and PDF content but never activates external generators', () => {
  expect(input).toMatchObject({
    requirement: 'Edge detection',
    language: 'en-US',
    enableWebSearch: false,
    enableTTS: false,
    enableVideoGeneration: false,
  })
  expect(() => parseStudioInput({ requirement: ' ' })).toThrow()
  expect(() => parseStudioInput({ requirement: 'one', pdfContent: { text: 12 } })).toThrow()
  expect(() => parseStudioInput({ requirement: 'one', pdfContent: { text: 'ok', images: [{}] } })).toThrow()
})

test('real outline, question and narration pipeline persists before reporting success', async () => {
  const writes: Record<string, any>[] = []
  send.mockImplementation(async (url: URL, opts) => {
    expect(url.origin).toBe('https://study.example.test')
    expect(opts.headers.get('Authorization')).toBe(bearer)
    if (opts.method === 'POST') return Response.json({ id, writer })
    if (opts.method === 'PATCH') {
      expect(opts.headers.get('X-Studio-Writer')).toBe(writer)
      writes.push(JSON.parse(opts.body))
      return Response.json({ ok: true })
    }
    return Response.json({
      id,
      writer,
      status: 'succeeded',
      step: 'completed',
      progress: 100,
      scenes: 1,
      total: 1,
    })
  })
  const ticket = await begin(bearer)
  const start = await accepted(ticket.id).json()
  expect(start).toMatchObject({ jobId: id, status: 'queued', pollIntervalMs: 5000 })
  expect(JSON.stringify(start)).not.toContain(writer)
  model
    .mockResolvedValueOnce({
      text: JSON.stringify([{ type: 'quiz', title: 'Quiz', description: 'Filters', keyPoints: ['Edges'] }]),
    })
    .mockResolvedValueOnce({
      text: JSON.stringify([
        {
          type: 'single',
          question: 'Which filter?',
          options: ['Sobel', 'Median'],
          answer: ['A'],
          analysis: 'Gradient',
        },
      ]),
    })
    .mockResolvedValueOnce({ text: '[{"type":"speech","text":"Try your answer."}]' })
  await runLesson(bearer, ticket, input)
  expect(model).toHaveBeenCalledTimes(3)
  expect(writes.map((row) => row.step)).toContain('generating_outlines')
  expect(writes.map((row) => row.step)).toContain('generating_scenes')
  expect(writes.filter((row) => row.progress === 100)).toHaveLength(1)
  const last = writes.at(-1)!
  expect(last.status).toBe('succeeded')
  expect(last.lesson.stage.id).toBe(id)
  const adapted = studioLesson({ id, ...last.lesson }, id)
  expect(adapted.scenes[0]).toMatchObject({
    type: 'quiz',
    content: { questions: [{ question: 'Which filter?' }] },
  })
  const status = await (await inspectStudio(bearer, id)).json()
  expect(status).toMatchObject({
    done: true,
    result: { classroomId: id, url: 'https://study.example.test/classroom/' + id },
  })
  expect(JSON.stringify(status)).not.toContain(writer)
})

test('invalid results stop before publication and do not include model errors', async () => {
  send.mockImplementation(() => Response.json({ ok: true }))
  model.mockRejectedValueOnce(new Error('provider details'))
  await runLesson(bearer, { id, writer }, input)
  const writes = send.mock.calls.map((c) => JSON.parse(c[1].body))
  expect(writes.at(-1).status).toBe('failed')
  expect(writes.some((row) => row.lesson || row.status === 'succeeded')).toBe(false)
  expect(JSON.stringify(writes)).not.toContain('provider details')
})

test('only the same lesson can be rendered and scoring requires an exact set', () => {
  expect(() => studioLesson({ id, stage: { id: 'different' } as never, scenes: [] }, id)).toThrow()
  const multi = {
    id: 'q',
    type: 'multiple',
    question: 'Which?',
    options: ['A', 'B', 'C'].map((value) => ({ label: value, value })),
    answer: ['A', 'B'],
  }
  expect(correct(multi, ['B', 'A'])).toBe(true)
  expect(correct(multi, ['A'])).toBe(false)
  expect(correct(multi, ['A', 'B', 'C'])).toBe(false)
  expect(correct({ ...multi, type: 'short_answer' }, ['A', 'B'])).toBe(false)
})
