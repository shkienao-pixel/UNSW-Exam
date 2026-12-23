import { req } from './client'
import type { GenerateBody } from '../types'

export type JobKind = 'flashcards' | 'quiz' | 'classroom' | 'exam_mock'
export type StartRequest = { courseId: string } & (
  | { kind: 'flashcards' | 'quiz'; options?: GenerateBody }
  | { kind: 'exam_mock' }
  | { kind: 'classroom'; ids: number[] }
)
export interface Target {
  courseId: string
  kind: JobKind
}
export interface Handle extends Target {
  requestId: string
  jobId?: string
  sessionId?: string
}
interface Receipt {
  job_id: string
  job_type?: JobKind
  session_id?: string
}
type State =
  | { status: 'pending'; progress?: number; message?: string }
  | { status: 'failed'; error?: string }
  | { status: 'done'; result: string }
interface JobStatus {
  status: string
  id?: string
  course_id?: string
  job_type?: JobKind
  output_id?: number
  error_msg?: string
  request_payload?: { progress?: number }
}
interface LessonStatus {
  status: string
  job_id?: string
  classroom_id?: string
  progress?: number
  message?: string
  error?: string
}

export const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(value)
const course = (id: string) => '/courses/' + encodeURIComponent(id)
function confirm(handle: Handle, receipt: Receipt): Handle {
  if (
    !validId(receipt.job_id) ||
    (receipt.job_type && receipt.job_type !== handle.kind) ||
    (handle.kind === 'exam_mock' && !validId(receipt.session_id))
  )
    throw new Error('Missing job receipt')
  return { ...handle, jobId: receipt.job_id, sessionId: receipt.session_id }
}

/** The sole POST path. A restored handle is always looked up with GET. */
export async function submit(input: StartRequest, handle: Handle, signal: AbortSignal) {
  const prefix = course(input.courseId)
  const [url, body] =
    input.kind === 'classroom'
      ? (['/classroom/generate', { course_id: input.courseId, artifact_ids: input.ids }] as const)
      : input.kind === 'exam_mock'
        ? ([prefix + '/exam/mock/generate', { num_mcq: 15, num_short: 5 }] as const)
        : ([prefix + '/generate/' + input.kind, input.options ?? {}] as const)
  const receipt = await req<Receipt>(url, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Idempotency-Key': handle.requestId },
    signal,
  })
  return confirm(handle, receipt)
}

export async function recover(handle: Handle, signal: AbortSignal) {
  const receipt = await req<Receipt>(
    course(handle.courseId) + '/job-requests/' + encodeURIComponent(handle.requestId),
    { signal },
  )
  if (receipt.job_type !== handle.kind) throw new Error('Unexpected job type')
  return confirm(handle, receipt)
}

export async function inspect(handle: Handle, signal: AbortSignal): Promise<State> {
  if (!validId(handle.jobId)) throw new Error('Missing job ID')
  if (handle.kind === 'classroom') {
    const info = await req<LessonStatus>('/classroom/jobs/' + handle.jobId, { signal })
    if (info.job_id && info.job_id !== handle.jobId) throw new Error('Unexpected classroom')
    if (info.status === 'succeeded' && validId(info.classroom_id))
      return { status: 'done', result: info.classroom_id }
    if (info.status === 'failed') return { status: 'failed', error: info.error }
    if (info.status === 'queued' || info.status === 'running')
      return { status: 'pending', progress: info.progress, message: info.message }
    throw new Error('Unknown lesson status')
  }
  const job = await req<JobStatus>(course(handle.courseId) + '/jobs/' + handle.jobId, { signal })
  if (
    (job.course_id && job.course_id !== handle.courseId) ||
    (job.job_type && job.job_type !== handle.kind) ||
    (job.id && job.id !== handle.jobId)
  )
    throw new Error('Unexpected receipt')
  if (job.status === 'failed') return { status: 'failed', error: job.error_msg }
  if (job.status === 'pending' || job.status === 'processing') {
    const step = job.status === 'processing' ? job.request_payload?.progress : undefined
    return typeof step === 'number' && Number.isSafeInteger(step) && step > 0 && step < 100
      ? { status: 'pending', progress: step }
      : { status: 'pending' }
  }
  if (job.status === 'done') {
    if (handle.kind === 'exam_mock' && validId(handle.sessionId))
      return { status: 'done', result: handle.sessionId }
    if (handle.kind !== 'exam_mock' && Number.isSafeInteger(job.output_id) && Number(job.output_id) > 0)
      return { status: 'done', result: String(job.output_id) }
  }
  throw new Error('Unconfirmed result')
}
