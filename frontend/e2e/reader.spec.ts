import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect, fixtures } from './fixture'

const pdf = readFileSync(join(process.cwd(), 'preview', 'fixtures', 'sobel-lab.pdf'))
const file = {
  id: 73,
  course_id: 'vision',
  file_type: 'pdf',
  doc_type: 'tutorial',
  file_name: 'Sobel Lab.pdf',
  status: 'approved',
  is_locked: false,
  storage_path: 'private/lab.pdf',
  week: 2,
  created_at: '2026-04-02T10:00:00Z',
}
const signing = '/courses/vision/artifacts/73/link'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function privateLab(page: Page, expire = false) {
  let generation = 0
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path === '/courses/vision/artifacts') return route.fulfill({ json: [file] })
      if (path === '/courses/ml/artifacts') return route.fulfill({ json: [] })
      if (path === signing) {
        generation++
        const storage_url =
          'https://storage.example.test/storage/v1/object/sign/private/lab.pdf?token=short-lived-' +
          generation
        return route.fulfill({ json: { storage_url, file_name: file.file_name, expires_in: 120 } })
      }
    },
  })
  const requests: string[] = []
  await page.route('https://storage.example.test/**', async (route) => {
    const request = route.request()
    const token = new URL(request.url()).searchParams.get('token')!
    requests.push(token)
    expect(request.headers().authorization).toBeUndefined()
    expect(request.headers().referer).toBeUndefined()
    const denied = expire && token === 'short-lived-1'
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      status: denied ? 403 : 200,
      contentType: 'application/pdf',
      body: denied ? 'Expired' : pdf,
    })
  })
  await page.goto('/library')
  await button(page, '预览').click()
  return { requests, calls }
}

test('a private PDF reopens at its last page without retaining or reusing the signed URL', async ({
  page,
}) => {
  const { requests, calls } = await privateLab(page)
  const region = page.locator('.pdf-scroll')
  const words = page.locator('.pdf-text')
  await expect(words).toContainText('The Sobel operator')
  await expect(button(page, '上一页讲义')).toBeDisabled()
  await region.focus()
  await page.keyboard.press('PageDown')
  await expect(words).toContainText('垂直于局部边缘')
  await expect(button(page, '下一页讲义')).toBeDisabled()
  await expect(page.getByRole('link', { name: '在新窗口打开' })).toHaveAttribute('href', '/files/vision/73')
  await button(page, '关闭').click()
  await page.reload()
  await button(page, '预览').click()
  await expect(words).toContainText('Gradient direction')
  const serialized = await page.evaluate(() => JSON.stringify([sessionStorage, localStorage]))
  expect(serialized).not.toContain('short-lived-')
  expect(serialized).not.toContain('Gradient direction')
  const input = page.getByLabel('讲义页码', { exact: true })
  await input.fill('0')
  await input.press('Enter')
  await expect(input).toHaveValue('2')
  await input.fill('1')
  await input.press('Enter')
  await expect(words).toContainText('一阶偏导数')
  expect(requests).toEqual(['short-lived-1', 'short-lived-2'])
  expect(calls.filter((c) => c.path === signing)).toHaveLength(2)
  expect(calls.filter((c) => c.path.includes('/unlock'))).toEqual([])
})

test('an expired PDF shows a fallback and retry requests a fresh link without buying it', async ({
  page,
}) => {
  const { requests, calls } = await privateLab(page, true)
  await expect(page.getByText('暂时不能逐页阅读')).toBeVisible()
  await expect(button(page, '浏览器预览')).toBeVisible()
  await expect(page.getByRole('link', { name: '在新窗口打开' })).toBeVisible()
  await button(page, '重试').click()
  await expect(page.locator('.pdf-text')).toContainText('一阶偏导数')
  expect(requests).toEqual(['short-lived-1', 'short-lived-2'])
  expect(calls.filter((c) => c.path === signing).map((c) => c.method)).toEqual(['GET', 'GET'])
  expect(calls.some((c) => c.path.includes('unlock'))).toBe(false)
})

test('an external viewer keeps the original link when it cannot share the file with page view', async ({
  page,
}) => {
  await fixtures(page, {
    override(route, { path }) {
      if (path === '/courses/ml/artifacts') return route.fulfill({ json: [] })
    },
  })
  await page.goto('/library')
  await button(page, '预览').click()
  await expect(page.locator('iframe')).toBeVisible()
  await button(page, '逐页阅读').click()
  await expect(page.getByText('暂时不能逐页阅读')).toBeVisible()
  await button(page, '浏览器预览').click()
  await expect(page.locator('iframe')).toHaveAttribute('title', 'Week-01-Fundamentals.pdf')
  await expect(page.getByRole('link', { name: '在新窗口打开' })).toHaveAttribute(
    'href',
    'https://files.example.test/lecture.pdf',
  )
})
