/** The authoring engine runs here. The study API owns the student's record.
 * Neither the writer receipt nor the bearer is returned to the browser.
 */
import { apiError, apiSuccess } from '@/lib/classroom/server/api-response'
import type {
  GenerateClassroomInput,
  ClassroomGenerationProgress,
} from '@/lib/classroom/server/classroom-generation'
import { backend, BadRequest } from './backend'

export interface Ticket {
  id: string
  writer: string
}
interface Progress {
  id: string
  status: 'running' | 'succeeded' | 'queued' | 'failed'
  step: string
  message: string
  progress: number
  total: number | null
  scenes: number
}

const validId = (s: unknown): s is string =>
  typeof s === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s)
const site = () => (process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL).origin : '')
const pollUrl = (id: string) => site() + '/api/classroom/' + id

export function parseStudioInput(raw: Record<string, unknown>): GenerateClassroomInput {
  if (typeof raw.requirement !== 'string' || !raw.requirement.trim())
    throw new BadRequest('Missing required field: requirement')
  const input: GenerateClassroomInput = {
    requirement: raw.requirement.trim(),
    language: raw.language === 'en-US' ? 'en-US' : 'zh-CN',
    enableWebSearch: false,
    enableImageGeneration: false,
    enableVideoGeneration: false,
    enableTTS: false,
  }
  if (raw.pdfContent != null) {
    const pdf = raw.pdfContent
    if (typeof pdf !== 'object' || !('text' in pdf) || typeof pdf.text !== 'string')
      throw new BadRequest('Invalid PDF content')
    const images = 'images' in pdf ? pdf.images : []
    if (!Array.isArray(images) || images.some((x) => typeof x !== 'string'))
      throw new BadRequest('Invalid PDF images')
    input.pdfContent = { text: pdf.text, images }
  }
  return input
}

async function call(bearer: string, suffix = '', method = 'GET', step?: unknown, writer?: string) {
  const headers = new Headers({ Authorization: bearer })
  if (writer) headers.set('X-Studio-Writer', writer)
  if (step) headers.set('Content-Type', 'application/json')
  const result = await fetch(backend('/studio/jobs' + suffix), {
    method,
    headers,
    body: JSON.stringify(step),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  if (!result.ok) {
    const message: Record<number, string> = {
      401: 'Sign in required',
      403: 'Members only',
      404: 'Classroom not found',
      409: 'Job expired',
      429: 'Please wait for active jobs to finish',
    }
    throw new BadRequest(message[result.status] ?? 'Classroom service unavailable', result.status)
  }
  return result.json()
}

export async function begin(bearer: string): Promise<Ticket> {
  const receipt = await call(bearer, '', 'POST')
  if (!validId(receipt.id) || !validId(receipt.writer)) throw new Error('Missing writer receipt')
  return receipt
}
export function accepted(id: string) {
  return apiSuccess(
    {
      jobId: id,
      status: 'queued',
      step: 'queued',
      message: 'Classroom generation job queued',
      pollUrl: pollUrl(id),
      pollIntervalMs: 5000,
    },
    202,
  )
}

export async function runLesson(bearer: string, ticket: Ticket, input: GenerateClassroomInput) {
  const { id, writer } = ticket
  const write = (body: unknown) => call(bearer, '/' + id, 'PATCH', body, writer)
  let progress = 0,
    generated = 0
  const report = async (status: ClassroomGenerationProgress) => {
    progress = Math.max(progress, Math.min(Math.floor(status.progress), 99))
    generated = status.scenesGenerated
    await write({
      status: 'running',
      step: status.step,
      progress,
      message: status.message.slice(0, 420),
      scenes: generated,
      total: status.totalScenes,
    })
  }
  try {
    const { generateClassroom } = await import('@/lib/classroom/server/classroom-generation')
    const { stage, scenes } = await generateClassroom(input, {
      stageId: id,
      onProgress: report,
    })
    await write({ status: 'succeeded', step: 'completed', progress: 100, lesson: { stage, scenes } })
  } catch {
    // The conditional update cannot replace an already committed lesson with a failure.
    try {
      await write({ status: 'failed', step: 'failed', progress, scenes: generated })
    } catch {
      console.warn('Standalone lesson status could not be confirmed')
    }
  }
}

export async function inspectStudio(bearer: string, id: string, lesson = false) {
  if (!validId(id)) return apiError('INVALID_REQUEST', 400, 'Invalid classroom id')
  if (lesson) {
    const classroom = await call(bearer, '/' + id + '/classroom')
    return apiSuccess({ classroom })
  }
  const info: Progress = await call(bearer, '/' + id)
  if (info.id !== id) throw new Error('Invalid classroom receipt')
  const completed = info.status === 'succeeded'
  return apiSuccess({
    jobId: id,
    status: info.status,
    step: info.step,
    progress: info.progress,
    message: info.message,
    pollUrl: pollUrl(id),
    pollIntervalMs: 5000,
    scenesGenerated: info.scenes,
    totalScenes: info.total ?? undefined,
    result: completed
      ? { classroomId: id, url: site() + '/classroom/' + id, scenesCount: info.scenes }
      : undefined,
    error: info.status === 'failed' ? info.message : undefined,
    done: completed || info.status === 'failed',
  })
}
