import { test, expect, fixtures } from './fixture'
import type { Page } from '@playwright/test'

const url = '/courses/vision?view=flashcards'
const launch = '/courses/vision/generate/flashcards'
const path = '/courses/vision/jobs/active'
const result = {
  id: 48,
  output_type: 'flashcards',
  course_id: 'vision',
  status: 'done',
  created_at: '2026-05-08T06:00:00Z',
  content: JSON.stringify([{ type: 'vocab', front: 'An image gradient', back: 'A change in intensity' }]),
}
async function begin(page: Page) {
  await page.goto(url)
  await page.getByRole('button', { name: /生成新一组/ }).click()
  await page.getByRole('button', { name: '确认生成' }).click()
}

test('a lost POST receipt survives reload and is only recovered with GET', async ({ page }) => {
  let key = ''
  let done = false
  const calls = await fixtures(page, {
    override(route, { path: p }) {
      if (p === launch) {
        key = route.request().headers()['idempotency-key']
        return route.abort('connectionreset')
      }
      if (p === '/courses/vision/job-requests/' + key)
        return route.fulfill({ json: { job_id: 'active', job_type: 'flashcards' } })
      if (p === path)
        return route.fulfill({ json: done ? { status: 'done', output_id: 48 } : { status: 'processing' } })
      if (done && p.endsWith('/outputs')) return route.fulfill({ json: [result] })
    },
  })
  await begin(page)
  await expect.poll(() => key).toMatch(/^[0-9a-f-]{36}$/)
  await expect(page.locator('.job-shelf')).toContainText(/核对提交|正在生成/)
  await page.reload()
  await expect.poll(() => calls.filter((c) => c.path === path).length).toBeGreaterThan(0)
  await expect(page.locator('.job-shelf')).toContainText('正在生成')
  await page.getByRole('button', { name: '收起任务' }).click()
  await expect(page.getByText('1 项任务')).toBeVisible()
  done = true
  await expect(page.locator('.generation-ready')).toContainText('新题已生成')
  await expect(page.locator('.job-shelf .done')).toHaveCount(0)
  await expect(page.getByText('An image gradient')).toBeVisible()
  const requests = calls.filter((c) => c.path.includes('/job-requests/'))
  expect(requests.length).toBeGreaterThan(0)
  expect(requests.every((c) => c.method === 'GET' && c.path.endsWith(key))).toBe(true)
  expect(calls.filter((c) => c.path === launch)).toHaveLength(1)
  expect(
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('exam:pending:'))),
  ).toEqual([])
})

test('an interrupted job retains the old set, manual status checks cannot trigger purchases', async ({
  page,
}) => {
  let ready = false
  const calls = await fixtures(page, {
    override(route, { path: p }) {
      if (p === launch) return route.fulfill({ json: { job_id: 'active' } })
      if (p === path)
        return ready
          ? route.fulfill({ json: { status: 'done', output_id: 48 } })
          : route.fulfill({ status: 503, json: { detail: 'unavailable' } })
      if (ready && p.endsWith('/outputs')) return route.fulfill({ json: [result] })
    },
  })
  await begin(page)
  await expect(page.getByRole('button', { name: '继续检查' })).toBeVisible()
  await expect(page.getByText('What does a Sobel filter detect?')).toBeVisible()
  await expect(page.getByRole('button', { name: /生成新一组/ })).toHaveCount(0)
  await page.getByRole('button', { name: '关闭任务提示' }).click()
  await expect(page.getByRole('dialog')).toContainText('不会取消')
  await page.getByRole('button', { name: '取消', exact: true }).click()
  ready = true
  await page.getByRole('button', { name: '继续检查' }).click()
  await expect(page.getByText('An image gradient')).toBeVisible()
  expect(calls.filter((c) => c.path === launch)).toHaveLength(1)
  expect(calls.filter((c) => c.path === path)).toHaveLength(4)
})

test('a delayed failure is not advertised as a successful set and a second account never reads the job', async ({
  page,
}) => {
  let user = 'student'
  const calls = await fixtures(page, {
    override(route, { path: p }) {
      if (p === '/auth/me') return route.fulfill({ json: { id: user, email: user + '@example.test' } })
      if (p === launch) return route.fulfill({ json: { job_id: 'active' } })
      if (p === path) return route.fulfill({ json: { status: 'failed', error_msg: '没有可用资料' } })
    },
  })
  await begin(page)
  await expect(page.locator('.job-shelf')).toContainText('正在生成')
  user = 'other'
  await page.reload()
  await expect(page.getByRole('button', { name: /生成新一组/ })).toBeEnabled()
  await expect(page.locator('.job-item')).toHaveCount(0)
  expect(calls.filter((c) => c.path === path)).toHaveLength(0)
  user = 'student'
  await page.reload()
  await expect(page.locator('.job-shelf')).toContainText('没有可用资料')
  await expect(page.getByText(/生成完成，查看/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /生成新一组/ })).toBeEnabled()
  expect(calls.filter((c) => c.path === launch)).toHaveLength(1)
})
