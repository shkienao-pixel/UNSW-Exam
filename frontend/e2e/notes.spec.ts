import { pick } from './pick'
import { expect, test, fixtures, capture } from './fixture'
import type { Page } from '@playwright/test'
type Note = { course_id?: string; page: number; content: unknown[] }
const path = '/courses/vision?view=flashcards'
async function setup(page: Page, fail = false, renew = false) {
  if (renew) await page.addInitScript(() => localStorage.setItem('refresh_token', 'refresh-first'))
  const saved = new Map<string, unknown[]>()
  const calls = await fixtures(page, {
    override: (route, { path, method, body }) => {
      const url = new URL(route.request().url())
      const scope = url.searchParams.get('course_id') ?? 'global'
      const page = url.searchParams.get('page') ?? '1'
      if (path === '/auth/refresh') {
        expect(body).toEqual({ refresh_token: 'refresh-first' })
        return route.fulfill({
          json: { access_token: 'refreshed', refresh_token: 'refresh-next', expires_in: 3600 },
        })
      }
      if (path === '/notes/block/pages') return route.fulfill({ json: { pages: [1] } })
      if (path === '/notes/block' && method === 'GET')
        return route.fulfill({ json: { content: saved.get(scope + page) ?? [] } })
      if (path === '/notes/block' && method === 'PUT') {
        if (renew && route.request().headers().authorization !== 'Bearer refreshed')
          return route.fulfill({ status: 401, json: { detail: 'Invalid or expired token' } })
        if (fail) {
          fail = false
          return route.fulfill({ status: 503, json: { detail: 'Save failed' } })
        }
        const data = body as Note
        saved.set((data.course_id ?? 'global') + data.page, data.content)
        return route.fulfill({ json: { ok: true } })
      }
    },
  })
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto(path)
  await btn('笔记').click()
  const editor = page.locator('.bn-editor[contenteditable=true]')
  await expect(editor).toBeVisible({ timeout: 30000 })
  return { btn, calls, saved, editor }
}
test('a slow course lookup on reload never opens a general notebook', async ({ page }) => {
  let release!: () => void
  const ready = new Promise<void>((resolve) => {
    release = resolve
  })
  let scope: string | null = null
  await fixtures(page, {
    override(route, { path }) {
      if (path === '/enrollments/status')
        return ready.then(() =>
          route.fulfill({ json: { enrolled_course_ids: ['vision'], slots_used: 1, slots_remaining: 3 } }),
        )
      if (path === '/notes/block/pages') return route.fulfill({ json: { pages: [1] } })
      if (path === '/notes/block') {
        scope = new URL(route.request().url()).searchParams.get('course_id')
        return route.fulfill({ json: { content: [] } })
      }
    },
  })
  await page.goto(path)
  const notes = page.getByRole('button', { name: '笔记', exact: true })
  try {
    await expect(notes).toBeDisabled()
    await expect(page.getByRole('button', { name: 'AI 问答', exact: true })).toBeDisabled()
  } finally {
    release()
  }
  await notes.click()
  await expect(page.getByLabel('选择笔记本')).toHaveAttribute('data-value', 'vision')
  await expect(page.getByLabel('选择笔记本')).toContainText('Computer Vision')
  await expect(page.getByLabel('选择笔记本')).toContainText('计算机视觉')
  await expect.poll(() => scope).toBe('vision')
})
test('changing pages, switching notebooks and closing immediately all flush the correct document', async ({
  page,
}) => {
  const { editor, calls, btn, saved } = await setup(page)
  await expect(page.getByLabel('选择笔记本')).toHaveAttribute('data-value', 'vision')
  await editor.click()
  await page.keyboard.insertText('Sobel 计算梯度')
  await btn('新增一页').click()
  await expect(page.getByLabel('笔记页码')).toHaveAttribute('data-value', '2')
  expect(JSON.stringify(saved.get('vision1'))).toContain('Sobel 计算梯度')
  await editor.click()
  await page.keyboard.insertText('Second page')
  await btn('上一页').click()
  await expect(editor).toContainText('Sobel 计算梯度')
  expect(JSON.stringify(saved.get('vision2'))).toContain('Second page')
  await capture(page, 'notes')
  await pick(page.getByLabel('选择笔记本'), '')
  await expect(editor).not.toContainText('Sobel')
  await editor.click()
  await page.keyboard.insertText('My global note')
  await btn('关闭').click()
  await expect(page.locator('.notes-window')).toHaveCount(0)
  expect(JSON.stringify(saved.get('global1'))).toContain('My global note')
  expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(3)
})
test('failed save blocks navigation, allows draft recovery and retries explicitly', async ({ page }) => {
  const { editor, btn, saved } = await setup(page, true)
  await editor.click()
  await page.keyboard.insertText('Important notes')
  await btn('新增一页').click()
  await expect(page.getByText('尚未保存')).toBeVisible()
  await expect(page.getByLabel('笔记页码')).toHaveAttribute('data-value', '1')
  await expect(editor).toContainText('Important notes')
  await btn('暂存至本标签页并关闭').click()
  await btn('笔记').click()
  await btn('恢复本地草稿').click()
  await expect(editor).toContainText('Important notes')
  await expect(page.getByText('已保存', { exact: true })).toBeVisible()
  expect(JSON.stringify(saved.get('vision1'))).toContain('Important notes')
})
test('guest scratchpad stays out of shared accounts', async ({ page }) => {
  const calls = await fixtures(page, { guest: true })
  await page.goto(path)
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  const editor = page.locator('.bn-editor[contenteditable=true]')
  await editor.click()
  await page.keyboard.insertText('Private guest draft')
  await page.getByRole('dialog', { name: '笔记' }).getByRole('button', { name: '关闭' }).click()
  await page.getByRole('button', { name: '笔记', exact: true }).click()
  await expect(editor).toContainText('Private guest draft')
  expect(calls.some((c) => c.path.includes('/notes/'))).toBe(false)
})

test('the first save can renew an expired session without resetting the notebook', async ({ page }) => {
  const { editor, btn, saved, calls } = await setup(page, false, true)
  await editor.click()
  await page.keyboard.insertText('Before renewal')
  await btn('新增一页').click()
  await expect(page.getByLabel('笔记页码')).toHaveAttribute('data-value', '2')
  await editor.click()
  await page.keyboard.insertText('After renewal')
  await btn('上一页').click()
  await expect(editor).toContainText('Before renewal')
  expect(JSON.stringify(saved.get('vision2'))).toContain('After renewal')
  expect(calls.filter((c) => c.path === '/auth/refresh')).toHaveLength(1)
  expect(await page.evaluate(() => localStorage.getItem('refresh_token'))).toBe('refresh-next')
})
