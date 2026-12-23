import { pick } from './pick'
import { test, expect, fixtures } from './fixture'
import type { Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

const textFile = (id: number) => ({
  id,
  course_id: 'vision',
  file_type: 'text',
  file_name: 'Week ' + id + ' · Tutorial.txt',
  doc_type: 'tutorial',
  status: 'approved',
  created_at: '2026-03-01T10:00:00Z',
  week: id,
  storage_url: 'https://files.example.test/' + id + '.txt',
})

test('file-only questions isolate history and keep a normal unsent draft, without framing text files', async ({
  page,
}) => {
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path === '/courses/vision/artifacts') return route.fulfill({ json: [textFile(2), textFile(3)] })
      if (path === '/courses/ml/artifacts') return route.fulfill({ json: [] })
      if (path.includes('/ask/file/')) {
        const id = Number(path.split('/').at(-2))
        const file = textFile(id)
        return route.fulfill({
          contentType: 'text/event-stream',
          body:
            'data: ' +
            JSON.stringify({
              type: 'done',
              answer: '【English】\nAnswer ' + id + '\n【中文】\n解析 ' + id,
              sources: [{ ...file, artifact_id: id }],
            }) +
            '\n\n',
        })
      }
    },
  })
  await page.goto('/courses/vision?view=resources')
  await button(page, 'AI 问答').click()
  const composer = page.locator('.ask-window')
  const field = composer.getByRole('textbox')
  const draft = 'Keep my general question here.'
  await field.fill(draft)
  const close = () => composer.getByRole('button', { name: '关闭', exact: true }).click()
  await close()
  for (const id of [2, 3, 2]) {
    await page
      .locator('.file-row')
      .filter({ hasText: 'Week ' + id })
      .first()
      .getByRole('button', { name: '学习' })
      .click()
    await expect(page.locator('dialog iframe')).toHaveCount(0)
    await button(page, '问这份资料').click()
    await expect(field).toHaveValue('')
    await expect(composer.locator('.ask-document')).toContainText('Week ' + id)
    await expect(composer).not.toContainText('Answer ' + (5 - id))
    await field.fill('Explain Week ' + id)
    await button(page, '发送').click()
    await expect(composer.locator('.ask-reply').last()).toContainText('解析 ' + id)
    await expect(composer.locator('.ask-sources a').last()).toHaveText(textFile(id).file_name)
    await button(page, '回到原草稿').click()
    await expect(field).toHaveValue(draft)
    await close()
  }
  const chats = calls.filter((c) => c.path.includes('/ask/'))
  expect(chats.map((c) => c.path)).toEqual(
    [2, 3, 2].map((id) => '/courses/vision/generate/ask/file/' + id + '/stream'),
  )
  expect(chats[1].body).toMatchObject({ history: [] })
  expect(JSON.stringify(chats[2].body)).toContain('Answer 2')
  expect(JSON.stringify(chats[2].body)).not.toContain('Answer 3')
  expect(JSON.stringify(chats)).not.toContain(draft)
})

test('cancelling a set is free, a rapid second press spends once and no old set appears while waiting', async ({
  page,
}) => {
  let accept = false
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path === '/courses/vision/artifacts') return route.fulfill({ json: [textFile(2)] })
      if (path === '/courses/ml/artifacts') return route.fulfill({ json: [] })
      if (path.endsWith('/jobs/job1'))
        return route.fulfill({ json: accept ? { status: 'done', output_id: 14 } : { status: 'processing' } })
      if (path.endsWith('/outputs')) {
        const example = (id: number, front: string) => ({
          id,
          course_id: 'vision',
          output_type: 'flashcards',
          status: 'done',
          created_at: '2026-04-01',
          content: JSON.stringify([{ type: 'vocab', front, back: 'Edges' }]),
        })
        const old = example(12, 'Unrelated old deck')
        return route.fulfill({ json: accept ? [example(14, 'A question from Week 2'), old] : [old] })
      }
    },
  })
  await page.goto('/library')
  await button(page, '学习').click()
  await button(page, '用它出题').click()
  await button(page, '取消').click()
  await expect(page.getByRole('dialog')).toContainText('Week 2')
  expect(calls.some((c) => c.path.includes('/generate/'))).toBe(false)
  await button(page, '用它出题').click()
  await page.getByRole('dialog').getByRole('button', { name: '闪卡', exact: true }).click()
  const confirm = button(page, '确认生成')
  const rect = await confirm.boundingBox()
  if (!rect) throw Error('Missing confirmation')
  await page.mouse.dblclick(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await expect(page).toHaveURL(/view=flashcards&from=library/)
  await expect(page.locator('.job-shelf')).toContainText('正在生成')
  await expect.poll(() => calls.some((c) => c.path.endsWith('/outputs'))).toEqual(true)
  await expect(page.locator('.course-view')).not.toContainText('Unrelated old deck')
  accept = true
  await expect(page.locator('.term-front')).toContainText('A question from Week 2')
  await expect(page.locator('.job-shelf .done')).toHaveCount(0)
  const generated = calls.filter((c) => c.path.endsWith('/generate/flashcards'))
  expect(generated).toHaveLength(1)
  expect(generated[0].body).toEqual({ artifact_ids: [2] })
  await page.locator('.study-return').click()
  await expect(page).toHaveURL(/\/library$/)
})

test('recover only the failed flashcard save, only in its own course, without storing the answer text', async ({
  page,
}) => {
  let offline = true
  const calls = await fixtures(page, {
    override(route, { path, method }) {
      if (path.endsWith('/flashcard-mistakes') && method === 'POST' && offline)
        return route.fulfill({ status: 503, json: { detail: 'Unavailable' } })
    },
  })
  await page.goto('/courses/vision?view=flashcards')
  await button(page, '查看答案').click()
  await button(page, '没记住').click()
  const retry = button(page, '重试保存')
  await expect(retry).toBeVisible()
  const intents = () =>
    page.evaluate(() =>
      Object.entries(sessionStorage).filter(([key]) => key.startsWith('exam:pending-mark:')),
    )
  const saved = await intents()
  expect(saved).toHaveLength(1)
  expect(JSON.stringify(saved)).not.toMatch(/Sobel|Edges|fixture-only/)
  await page.goto('/courses/ml?view=flashcards')
  await expect(page.getByText('查看答案')).toBeVisible()
  await expect(retry).toHaveCount(0)
  await page.goto('/courses/vision?view=flashcards')
  await expect(retry).toBeVisible()
  await expect(page.locator('.deck-track')).toContainText('2 / 2')
  offline = false
  await retry.click()
  await expect(page.getByText('已加入错题本')).toBeVisible()
  expect(await intents()).toHaveLength(0)
  const saves = calls.filter((c) => c.path.endsWith('/flashcard-mistakes') && c.method === 'POST')
  expect(saves).toHaveLength(2)
  expect(saves[1].body).toMatchObject({ card_index: 0, card_type: 'vocab', card_back: 'Edges' })
})

test('a single unlock in Locked files does not disappear and stays reachable after closing the preview', async ({
  page,
}) => {
  const calls = await fixtures(page)
  await page.goto('/library')
  await pick(page.getByRole('combobox', { name: '访问权限' }), 'locked')
  const unlock = button(page, '解锁 · 50')
  await unlock.click()
  await button(page, '取消').click()
  expect(calls.filter((c) => c.path.endsWith('/unlock'))).toHaveLength(0)
  await unlock.click()
  await button(page, '确认解锁').click()
  await expect(page.locator('iframe')).toHaveAttribute('title', 'Revision.pdf')
  await expect(page.locator('dialog[open] h2')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(page.locator('iframe')).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: '访问权限' })).toContainText('待解锁')
  await expect(page.locator('.unlock-receipt')).toContainText('Revision.pdf')
  await page.locator('.unlock-receipt button').click()
  await expect(page.locator('iframe')).toHaveAttribute('title', 'Revision.pdf')
  expect(calls.filter((c) => c.path.endsWith('/unlock'))).toHaveLength(1)
})

test('a lost unlock response checks current permission without starting another purchase', async ({
  page,
}) => {
  let state = 'locked'
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path === '/courses/ml/artifacts') return route.fulfill({ json: [] })
      if (path === '/courses/vision/artifacts') {
        if (state === 'lost') return route.abort('connectionreset')
        return route.fulfill({
          json: [
            {
              ...textFile(2),
              is_locked: state === 'locked',
              file_type: 'pdf',
              file_name: 'Revision.pdf',
              storage_url: state === 'locked' ? null : 'https://files.example.test/revision.pdf',
            },
          ],
        })
      }
      if (path.endsWith('/2/unlock')) {
        state = 'lost'
        return route.abort('connectionreset')
      }
    },
  })
  await page.goto('/library')
  await button(page, '解锁 · 50').click()
  await button(page, '确认解锁').click()
  const check = button(page, '核对解锁状态')
  await expect(check).toBeVisible()
  await expect(button(page, '确认解锁')).toHaveCount(0)
  state = 'confirmed'
  await check.click()
  await expect(page.locator('iframe')).toHaveAttribute('title', 'Revision.pdf')
  expect(calls.filter((c) => c.path.endsWith('/unlock'))).toHaveLength(1)
})

test('reading notes keep the lecture mounted, stay in its course and block a failed close', async ({
  page,
}) => {
  let fail = true
  const reads: (string | null)[] = []
  const writes: { page: number; course_id?: string; content: unknown[] }[] = []
  let loads = 0
  page.on('request', (request) => {
    if (request.url() === 'https://files.example.test/lecture.pdf') loads++
  })
  await fixtures(page, {
    override(route, { path, method, body }) {
      if (path === '/courses/ml/artifacts') return route.fulfill({ json: [] })
      if (!path.startsWith('/notes/block')) return
      if (method === 'GET') {
        reads.push(new URL(route.request().url()).searchParams.get('course_id'))
        return route.fulfill({
          json: path.endsWith('pages') ? { pages: [1] } : { content: writes.at(-1)?.content ?? [] },
        })
      }
      if (method === 'PUT') {
        if (fail) return route.fulfill({ status: 503, json: { detail: 'Save failed' } })
        writes.push(body as (typeof writes)[number])
        return route.fulfill({ json: { ok: true } })
      }
    },
  })
  await page.goto('/library')
  const preview = button(page, '预览')
  const editor = page.locator('.reading-notes .bn-editor[contenteditable=true]')
  const start = button(page, '记笔记')
  const note = 'Strong gradients are perpendicular to edges. 梯度垂直于边缘。'
  await preview.click()
  await expect.poll(() => loads).toBe(1)
  await start.click()
  await expect(editor).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.reading-notes .scoped-course')).toContainText('Computer Vision')
  await expect(page.locator('.reading-notes .scoped-course')).toContainText('计算机视觉')
  await editor.click()
  await page.keyboard.insertText(note)
  const narrow = page.viewportSize()!.width <= 880
  if (narrow) {
    await button(page, '阅读资料').click()
    await expect(editor).toBeHidden()
  }
  await expect(page.locator('iframe')).toBeVisible()
  await button(page, '关闭').click()
  await expect(button(page, '重试保存')).toBeVisible()
  await expect(editor).toContainText(note)
  await expect(editor).toBeVisible()
  fail = false
  await button(page, '重试保存').click()
  await expect(page.locator('.reading-notes .note-state.saved')).toBeVisible()
  if (narrow) {
    await button(page, '阅读资料').click()
    await button(page, '课程笔记').click()
  }
  await expect(editor).toContainText(note)
  await button(page, '收起笔记').click()
  await expect(start).toBeFocused()
  await expect(page.locator('iframe')).toBeVisible()
  expect(loads).toBe(1)
  await start.click()
  await expect(editor).toContainText(note)
  await editor.click()
  await page.keyboard.insertText('Gradient magnitude')
  await button(page, '关闭').click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(reads.length).toBeGreaterThanOrEqual(4)
  expect(new Set(reads)).toEqual(new Set(['vision']))
  expect(writes).toHaveLength(2)
  for (const write of writes) expect(write).toMatchObject({ course_id: 'vision', page: 1 })
  expect(JSON.stringify(writes[1].content)).toContain('Gradient magnitude')
  await preview.click()
  await start.click()
  await expect(editor).toContainText('Gradient magnitude')
})
