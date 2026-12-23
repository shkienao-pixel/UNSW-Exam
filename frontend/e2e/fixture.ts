import { test as base, expect, type Page, type Route } from '@playwright/test'
import type { Artifact, Course, Output } from '../src/lib/types'

const stamp = '2026-03-01T01:00:00Z'
const inTwoDays = new Date(Date.now() + 2 * 86400_000).toISOString()
const courses: Course[] = [
  {
    id: 'vision',
    code: 'COMP9517',
    name: '计算机视觉',
    exam_date: inTwoDays,
    created_at: stamp,
    updated_at: stamp,
  },
  {
    id: 'ml',
    code: 'COMP9417',
    name: 'Machine Learning and Data Mining',
    created_at: stamp,
    updated_at: stamp,
  },
  {
    id: 'alg',
    code: 'COMP9024',
    name: 'Data Structures and Algorithms',
    created_at: stamp,
    updated_at: stamp,
  },
]
const user = { id: 'student', email: 'learner@example.test' }
const token = { access_token: 'fixture-only', refresh_token: 'fixture-refresh', expires_in: 3600 }
const file: Artifact = {
  id: 1,
  course_id: 'vision',
  file_name: 'Week-01-Fundamentals.pdf',
  file_hash: 'hash',
  file_path: 'path',
  file_type: 'pdf',
  doc_type: 'lecture',
  status: 'approved',
  uploaded_by: user.id,
  created_at: stamp,
  storage_url: 'https://files.example.test/lecture.pdf',
}
const deck: Output = {
  id: 12,
  course_id: 'vision',
  output_type: 'flashcards',
  status: 'done',
  scope: 'all',
  model_used: 'fixture',
  created_at: stamp,
  content: JSON.stringify([
    { type: 'vocab', front: 'What does a Sobel filter detect?', back: 'Edges' },
    {
      type: 'mcq',
      question: 'What is the dimension of a grayscale image?',
      options: ['One', 'Two', 'Three'],
      answer: 'B',
      explanation: 'Rows and columns.',
    },
  ]),
}

export type Call = { path: string; method: string; body: unknown }
export type Handler = (route: Route, call: Call) => Promise<void> | undefined
export async function fixtures(
  page: Page,
  {
    guest = false,
    signedIn = true,
    override,
  }: { guest?: boolean; signedIn?: boolean; override?: Handler } = {},
) {
  const calls: Call[] = []
  const enrolled = ['vision', 'ml']
  let files = [
    file,
    {
      ...file,
      id: 2,
      uploaded_by: 'other',
      file_name: 'Revision.pdf',
      doc_type: 'revision' as const,
      is_locked: true,
      storage_url: undefined,
    },
  ]
  let balance = 1200
  let decks = [deck]
  if (signedIn)
    await page.addInitScript(
      ({ guest }) => {
        if (window !== window.top) return
        localStorage.setItem('access_token', 'fixture-only')
        if (guest) localStorage.setItem('user_role', 'guest')
      },
      { guest },
    )
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.hostname === 'files.example.test')
      return route.fulfill({ contentType: 'text/plain', body: 'Course material' })
    const internal = url.pathname.startsWith('/api/')
    const gateway = url.pathname.startsWith('/gateway/')
    if (
      !internal &&
      !gateway &&
      ['document', 'stylesheet', 'image', 'font', 'script', 'manifest', 'other'].includes(
        request.resourceType(),
      ) &&
      ['localhost', '127.0.0.1'].includes(url.hostname) &&
      url.port !== '8005'
    )
      return route.continue()
    if (
      !internal &&
      !gateway &&
      ['localhost', '127.0.0.1'].includes(url.hostname) &&
      url.port !== '8005' &&
      (url.pathname.startsWith('/_next/') || request.headers().rsc)
    )
      return route.continue()
    const path = url.pathname.replace(/^\/gateway/, '')
    const method = request.method()
    const body = request.headers()['content-type']?.includes('application/json')
      ? request.postDataJSON()
      : null
    const call = { method, path, body }
    calls.push(call)
    const handled = override?.(route, call)
    if (handled) return handled
    const ok = (json: unknown) => route.fulfill({ json })
    if (path === '/auth/me') return ok(user)
    if (path === '/auth/register') return ok({ status: 'otp_sent' })
    if (['/auth/verify-otp', '/auth/guest-token', '/auth/login'].includes(path)) return ok(token)
    if (path.startsWith('/auth/')) return ok({ ok: true })
    if (path === '/courses') return ok(courses)
    if (path === '/enrollments/status')
      return ok({
        current_term: 'T3',
        current_year: 2026,
        enrolled_course_ids: enrolled,
        slots_used: enrolled.length,
        slots_remaining: 4 - enrolled.length,
        max_per_term: 4,
        enrollment_cost: 100,
      })
    if (path === '/enrollments' && method === 'POST') {
      enrolled.push(body.course_id)
      balance -= 100
      return ok({ ok: true })
    }
    if (path === '/credits/balance') return ok({ balance })
    if (path === '/feedback') return ok({ ok: true, id: 'feedback' })
    if (path.endsWith('/artifacts') && method === 'GET')
      return ok(url.searchParams.has('status') ? [] : files)
    if (path.endsWith('/artifacts') && method === 'POST')
      return ok({ ...file, id: 45, file_name: 'Notes.txt', status: 'pending', file_type: 'text' })
    if (path.endsWith('/doc-type')) return ok({ ...file, doc_type: body.doc_type })
    if (path.endsWith('/unlock-all') || path.endsWith('/2/unlock')) {
      balance -= 50
      files = files.map((f) => ({ ...f, is_locked: false, storage_url: file.storage_url }))
      return ok({ ok: true, credits_spent: 50, unlocked_count: 1, storage_url: file.storage_url })
    }
    if (path.endsWith('/generate/translate')) {
      const glossary: Record<string, string> = {
        Edges: '边缘',
        Two: '二维',
        'Rows and columns.': '行与列。',
        'What does a Sobel filter detect?': '索贝尔滤波器检测什么？',
        'Sobel estimates the gradient.': '索贝尔算子估计梯度。',
        Sobel: '索贝尔算子',
        'A morphological operation.': '一种形态学运算。',
        'Learning training noise.': '学到了训练数据中的噪声。',
      }
      const translations = body.texts.map((t: string) => glossary[t])
      if (translations.every(Boolean)) return ok({ translations })
      return route.fulfill({ status: 502, json: { detail: 'TRANSLATION_UNAVAILABLE' } })
    }
    if (path.endsWith('/outputs')) return ok(guest ? [] : decks)
    if (path.endsWith('/generate/flashcards')) {
      decks = [{ ...deck, id: 14 }, deck]
      balance -= 100
      return ok({ job_id: 'job1' })
    }
    if (path.endsWith('/jobs/job1')) return ok({ status: 'done', output_id: 14 })
    if (path.endsWith('/outputs/14')) return ok(decks[0])
    if (path.endsWith('/review-count')) return ok({ active: 0 })
    if (path.endsWith('/flashcard-mistakes'))
      return method === 'POST' ? ok({ ...body, id: 32, mistake_status: 'active' }) : ok([])
    if (path.endsWith('/flashcard-mistakes/32')) return ok({ ok: true })
    if (path.endsWith('/mistakes') || path.endsWith('/favorites')) return ok([])
    return route.fulfill({ status: 404, json: { detail: 'Unhandled fixture: ' + path } })
  })
  return calls
}

export async function capture(page: Page, name: string) {
  if (process.env.EXAM_SCREENSHOTS) {
    const w = page.viewportSize()?.width
    await page.screenshot({ path: process.env.EXAM_SCREENSHOTS + '/' + name + '-' + w + '.png' })
  }
}

export const test = base.extend<{ health: void }>({
  health: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await use()
      if (!page.isClosed()) {
        expect(errors).toEqual([])
        const overflow = await page.evaluate(() =>
          Math.max(
            0,
            document.documentElement.scrollWidth - innerWidth,
            ...Array.from(document.querySelectorAll('main')).map((el) => el.scrollWidth - el.clientWidth),
          ),
        )
        expect(overflow).toBeLessThanOrEqual(1)
      }
    },
    { auto: true },
  ],
})
export { expect }
