import { beforeEach, afterEach, vi, expect, test } from 'vitest'
import { JobQueue } from '@/features/jobs/queue'
import { stageText } from '@/features/jobs/milestones'
import { persist, restored, forget, fromEarlierRelease } from '@/features/jobs/pending'
import { inspect } from '@/lib/http/jobs'

class Store {
  data = new Map<string, string>()
  get length() {
    return this.data.size
  }
  key(i: number) {
    return [...this.data.keys()][i]
  }
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
}
const target = { kind: 'quiz', courseId: 'intro' } as const
const handle = { ...target, requestId: 'request-one', jobId: 'receipt' }
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('localStorage', new Store())
  vi.stubGlobal('sessionStorage', new Store())
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('stores IDs only, discards a malformed handle and protects newer tabs', () => {
  persist('first', Object.assign({}, handle, { options: { prompt: 'private' }, error: 'private' }))
  expect(localStorage.getItem(localStorage.key(0)!)).not.toContain('private')
  expect(restored('second')).toEqual([])
  persist('first', { ...handle, requestId: 'two' })
  forget('first', handle)
  expect(restored('first')[0].requestId).toBe('two')
  localStorage.setItem(localStorage.key(0)!, JSON.stringify({ ...handle, jobId: '../credits' }))
  expect(restored('first')).toEqual([])
})
test('reads previous classroom and paper receipts and removes only matching records', () => {
  sessionStorage.setItem('classroom_job_intro', 'old-lesson')
  localStorage.setItem('mock_gen_intro', JSON.stringify({ jobId: 'mock', sessionId: 'paper' }))
  const lesson = fromEarlierRelease('me', { ...target, kind: 'classroom' })!
  expect(lesson.jobId).toBe('old-lesson')
  const mock = fromEarlierRelease('me', { ...target, kind: 'exam_mock' })!
  expect(mock.sessionId).toBe('paper')
  forget('me', lesson)
  expect(sessionStorage.length).toBe(0)
  expect(localStorage.length).toBe(1)
})
test('rapid clicks and another tab recover a single POST, cleanup cancels polling', async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json({ job_id: 'receipt' }))
  vi.stubGlobal('fetch', send)
  const first = new JobQueue('owner', vi.fn())
  const close = first.connect()
  const second = new JobQueue('owner', vi.fn())
  const stop = second.connect()
  await Promise.all([first.start(target), first.start(target), second.start(target)])
  expect(send).toHaveBeenCalledOnce()
  expect(second.snapshot()).toHaveLength(1)
  close()
  stop()
  await vi.advanceTimersByTimeAsync(10000)
  expect(send).toHaveBeenCalledOnce()
  expect(restored('owner')[0].jobId).toBe('receipt')
})
test.each([
  { status: 'done' },
  { status: 'done', output_id: 42, job_type: 'flashcards' },
  { status: 'done', output_id: 42, course_id: 'different' },
  { status: 'unavailable' },
])('unverified status never reports success %o', async (reply) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(reply)))
  await expect(inspect(handle, new AbortController().signal)).rejects.toThrow()
})
test('definite rejection leaves neither a paid job nor a pending handle', async () => {
  const send = vi.fn().mockResolvedValue(Response.json({ detail: 'low balance' }, { status: 402 }))
  vi.stubGlobal('fetch', send)
  const queue = new JobQueue('owner', vi.fn())
  const stop = queue.connect()
  await expect(queue.start(target)).rejects.toMatchObject({ status: 402 })
  expect(queue.snapshot()).toEqual([])
  expect(restored('owner')).toEqual([])
  await vi.advanceTimersByTimeAsync(5000)
  expect(send).toHaveBeenCalledOnce()
  stop()
})

test.each([
  [8, '读取课程资料', 'Reading materials'],
  [25, '编写题目', 'Writing questions'],
  [60, '独立验算', 'Solving independently'],
  [75, '核对双语解析', 'Checking explanations'],
  [85, '重新验题', 'Rechecking changes'],
  [95, '保存题组', 'Saving set'],
] as const)('shows verified generation milestone %i in both languages', (progress, zh, en) => {
  const job = { ...handle, status: 'pending', progress } as const
  expect(stageText(job, true)).toBe(zh)
  expect(stageText(job, false)).toBe(en)
  expect(stageText({ ...job, kind: 'classroom' }, true)).toBeUndefined()
})
test('never invent a worker stage from a queued, unknown or unconfirmed state', () => {
  expect(stageText(undefined, true)).toBeUndefined()
  expect(stageText({ ...handle, status: 'pending', progress: 99 }, true)).toBeUndefined()
  expect(stageText({ ...handle, status: 'pending' }, true)).toBeUndefined()
  expect(stageText({ ...handle, status: 'checking' }, true)).toBeUndefined()
  expect(stageText({ ...handle, status: 'done', result: 'saved' }, true)).toBeUndefined()
})

test('three concurrent sets leave capacity for answers and the library, without duplicate purchases', async () => {
  const status = vi.fn(async () => Response.json({ status: 'processing', request_payload: { progress: 60 } }))
  const send = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === 'POST'
      ? Response.json({ job_id: crypto.randomUUID(), session_id: crypto.randomUUID() })
      : status(),
  )
  vi.stubGlobal('fetch', send)
  const queue = new JobQueue('owner', vi.fn())
  const stop = queue.connect()
  await Promise.all(
    (['quiz', 'flashcards', 'exam_mock'] as const).map((kind) => queue.start({ courseId: 'intro', kind })),
  )
  await vi.advanceTimersByTimeAsync(60000)
  expect(queue.snapshot()).toHaveLength(3)
  expect(queue.snapshot().every((job) => job.status === 'pending' && job.progress === 60)).toBe(true)
  expect(send.mock.calls.length - status.mock.calls.length).toBe(3)
  expect(status.mock.calls.length).toBeGreaterThanOrEqual(24)
  expect(status.mock.calls.length).toBeLessThanOrEqual(33)
  stop()
})
