import type { Page } from '@playwright/test'
import { expect, test, fixtures } from './fixture'

const root = 'https://media.example.test/storage/v1/object/sign/exam-study-images/'
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)
const file = 'af'.repeat(16) + '.png'
const notes = 'notes/student/' + file,
  answers = 'answers/student/' + file,
  crop = 'questions/19/' + file,
  diagram = 'diagrams/student/' + file
const path = '/courses/vision?view=flashcards'
const fresh = (key: string) => root + key + '?token=fresh'
const mediaRoute = async (page: Page) => {
  await page.route(root + '**', (route) =>
    route.request().url().includes('token=fresh')
      ? route.fulfill({ contentType: 'image/png', body: pixel })
      : route.fulfill({ status: 403, body: 'Expired' }),
  )
}
function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}
async function loaded(page: Page, value: string) {
  const img = page.locator('img[src="' + fresh(value) + '"]').first()
  await expect(img).toBeVisible()
  await expect.poll(() => img.evaluate((n) => (n as HTMLImageElement).naturalWidth)).toBe(1)
}

test('a recovered notebook picture fetches its private link without dirtying the document', async ({
  page,
}) => {
  const calls = await fixtures(page, {
    override: (route, call) => {
      if (call.path === '/notes/block/pages') return route.fulfill({ json: { pages: [1] } })
      if (call.path === '/notes/block' && call.method === 'GET')
        return route.fulfill({
          json: {
            content: [
              { id: 'img', type: 'image', props: { url: root + notes, caption: 'Sample' }, children: [] },
            ],
          },
        })
      if (call.path === '/media/' + notes + '/link') return route.fulfill({ json: { url: fresh(notes) } })
    },
  })
  await mediaRoute(page)
  await page.goto(path)
  await button(page, '笔记').click()
  await loaded(page, notes)
  await page.getByRole('dialog', { name: '笔记' }).getByRole('button', { name: '关闭' }).click()
  expect(calls.filter((c) => c.method === 'PUT' || c.method === 'POST')).toEqual([])
})

test('an expired figure retries with the question id and a handwritten draft survives reload', async ({
  page,
}) => {
  let count = 0
  const calls = await fixtures(page, {
    override(route, call) {
      const url = new URL(route.request().url())
      if (call.path.endsWith('/past-exams'))
        return route.fulfill({
          json: [
            {
              artifact_id: 19,
              file_name: 'Image test',
              question_count: 1,
              created_at: '2026-01-01',
              is_unlocked: true,
            },
          ],
        })
      if (call.path.endsWith('/questions'))
        return route.fulfill({
          json: {
            questions: [
              {
                id: 101,
                question_index: 1,
                question_type: 'short_answer',
                question_text: 'Draw two points.',
                options: null,
                page_image_url: root + crop + '?token=expired',
                has_visual: true,
              },
            ],
            total: 1,
          },
        })
      if (call.path === '/media/' + crop + '/link') {
        expect(url.searchParams.get('question_id')).toBe('101')
        count++
        if (count === 1) return route.fulfill({ status: 503, json: { detail: 'Temporarily offline' } })
        return route.fulfill({ json: { url: fresh(crop) } })
      }
      if (call.path.endsWith('/answer-image')) return route.fulfill({ json: { url: fresh(answers) } })
      if (call.path === '/media/' + answers + '/link') return route.fulfill({ json: { url: fresh(answers) } })
    },
  })
  await mediaRoute(page)
  await page.goto('/courses/vision?view=quiz')
  await button(page, '开始作答').click()
  await button(page, '重新加载图片').click()
  await loaded(page, crop)
  await page
    .locator('input[type=file]')
    .last()
    .setInputFiles({ name: 'thought.png', mimeType: 'image/png', buffer: pixel })
  await loaded(page, answers)
  await page.getByLabel('你的答案').fill('Proof')
  await expect(page.getByText(/草稿已暂存/)).toBeVisible()
  const draft = await page.evaluate(() => JSON.stringify(sessionStorage))
  expect(draft).toContain('/answers/student/')
  expect(draft).not.toContain('token=fresh')
  await page.reload()
  await button(page, '继续作答').click()
  await loaded(page, answers)
  await expect(page.getByLabel('你的答案')).toHaveValue('Proof')
  expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([
    '/courses/vision/exam/answer-image',
  ])
})

test('a diagram stays visible once across chat reloads without another generation or a stored grant', async ({
  page,
}) => {
  const calls = await fixtures(page, {
    override(route, call) {
      if (call.path.endsWith('/ask/stream')) {
        const answer = 'An illustration\n\n---\n\n![辅助图解](' + fresh(diagram) + ')'
        return route.fulfill({
          contentType: 'text/event-stream',
          body:
            'data: ' +
            JSON.stringify({ type: 'done', answer, image_url: fresh(diagram), sources: [] }) +
            '\n\n',
        })
      }
      if (call.path === '/media/' + diagram + '/link') return route.fulfill({ json: { url: fresh(diagram) } })
    },
  })
  await mediaRoute(page)
  await page.goto(path)
  await button(page, 'AI 问答').click()
  await page.getByLabel('输入问题').fill('Explain the figure')
  await button(page, '发送').click()
  await loaded(page, diagram)
  await expect(page.locator('.ask-reply img')).toHaveCount(1)
  const saved = await page.evaluate(() => JSON.stringify(localStorage))
  expect(saved).toContain('/diagrams/student/')
  expect(saved).not.toContain('token=fresh')
  await page.reload()
  await button(page, 'AI 问答').click()
  await loaded(page, diagram)
  expect(calls.filter((c) => c.path.endsWith('/ask/stream'))).toHaveLength(1)
})
