import { test, expect, fixtures } from './fixture'
import { pick } from './pick'

test('course codes and both names lead to the same course and cross-course library', async ({ page }) => {
  await fixtures(page, {
    override(route, { path }) {
      if (path === '/courses/ml/artifacts')
        return route.fulfill({
          json: [
            {
              course_id: 'ml',
              id: 74,
              file_name: 'Fitting.pdf',
              doc_type: 'lecture',
              week: 5,
              status: 'approved',
              file_type: 'pdf',
              created_at: '2026-04-10',
              storage_url: 'https://files.example.test/fit.pdf',
            },
            {
              course_id: 'vision',
              id: 75,
              file_name: 'Foreign.pdf',
              doc_type: 'lecture',
              week: 6,
              status: 'approved',
            },
            {
              course_id: 'ml',
              id: 76,
              file_name: 'Pending.pdf',
              doc_type: 'lecture',
              week: 5,
              status: 'pending',
            },
          ],
        })
    },
  })
  await page.goto('/dashboard')
  const course = page.locator('.course-tile').filter({ hasText: 'COMP9517' })
  await expect(course).toContainText('Computer Vision')
  await expect(course).toContainText('计算机视觉')
  const search = page.getByRole('searchbox')
  for (const term of ['COMP 9517', 'computer vision', '计算机视觉']) {
    await search.fill(term)
    await expect(page.locator('.course-tile')).toHaveCount(1)
    await expect(course).toBeVisible()
  }
  await page.locator('.library-shortcut').click()
  await expect(page.locator('.shelf')).toHaveCount(2)
  const rows = page.locator('.file-row')
  await expect(rows).toHaveCount(3)
  await expect(page.locator('.hub')).not.toContainText(/Foreign.pdf|Pending.pdf/)
  for (const term of ['COMP9417', 'machine learning lecture', '机器学习 第5周', 'Week 5 Fitting']) {
    await search.fill(term)
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText('Fitting.pdf')
  }
  await search.clear()
  await pick(page.getByRole('combobox', { name: '资料周次' }), '5')
  await expect(rows).toHaveCount(1)
  await page.getByText('清除筛选').click()
  await pick(page.getByRole('combobox', { name: '访问权限' }), 'locked')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Revision.pdf')
  await page.locator('.shelf').last().click()
  await expect(page).toHaveURL(/courses\/ml\?view=resources/)
})

test('guest sees the library sign-up wall without requesting files', async ({ page }) => {
  const calls = await fixtures(page, { guest: true })
  await page.goto('/library')
  await expect(page.getByText('登录后查看课程资料库')).toBeVisible()
  expect(calls.filter((c) => c.path.includes('/artifacts'))).toHaveLength(0)
})

test('switching course keeps only the study tab and reaches the full library from the drawer', async ({
  page,
  isMobile,
}) => {
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path.endsWith('/outline/status'))
        return route.fulfill({ json: { status: 'locked', credits_required: 300 } })
    },
  })
  await page.goto('/courses/vision?view=outline&resume=130&group=private')
  const open = async () => {
    if (isMobile) await page.getByRole('button', { name: '打开菜单' }).click()
  }
  await open()
  const control = page.getByRole('combobox', { name: '切换课程' })
  await expect(control).toContainText('Computer Vision')
  await expect(control).toContainText('计算机视觉')
  await control.click()
  const options = page.getByRole('option')
  await expect(options).toHaveCount(2)
  await expect(options.last()).toContainText('Machine Learning')
  await expect(options.last()).toContainText('机器学习')
  await options.last().click()
  await expect(page).toHaveURL(/courses\/ml\?view=course-summary&mode=outline$/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect
    .poll(() => calls.filter((c) => c.path.includes('/ml/') && c.path.endsWith('/outline/status')).length)
    .toBeGreaterThan(0)
  await open()
  await expect(control).toContainText('COMP9417')
  await page.getByRole('link', { name: '全部课程资料库' }).click()
  await expect(page).toHaveURL(/\/library$/)
  await page.goto('/dashboard')
  await expect(page.locator('.can-resume')).toContainText('复习大纲')
  await page.locator('.can-resume').click()
  await expect(page).toHaveURL(/courses\/ml\?view=course-summary&mode=outline$/)
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
})
test('history uses a keyboard-accessible list even for just one study set', async ({ page }) => {
  await fixtures(page)
  await page.goto('/courses/vision?view=flashcards')
  const trigger = page.getByRole('combobox', { name: '历史记录' })
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('dialog', { name: '闪卡记录' })).toBeVisible()
  await expect(page.getByRole('option')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('listbox')).toContainText(/Sobel/)
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(page.locator('select')).toHaveCount(0)
})

test('card faces remain opaque only on the reading side after a full animated turn and back', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await fixtures(page)
  await page.goto('/courses/vision?view=flashcards')
  const front = page.locator('.term-front'),
    back = page.locator('.term-back')
  const plane = page.locator('.front-plane')
  async function readableFace(flipped: boolean) {
    const [current, hidden] = flipped ? [back, plane] : [plane, back]
    await expect(current).toHaveCSS('opacity', '1')
    await expect(hidden).toHaveCSS('opacity', '0')
    await expect(hidden).toHaveAttribute('inert', '')
    await expect
      .poll(() =>
        current.evaluate((el) => {
          const matrix = new DOMMatrixReadOnly(getComputedStyle(el).transform)
          return matrix.m11 > 0.99 && !el.hasAttribute('inert')
        }),
      )
      .toBe(true)
  }
  await readableFace(false)
  await front.focus()
  await page.keyboard.press('Space')
  await readableFace(true)
  await expect(page.locator('.deck-return')).toBeFocused()
  await page.keyboard.press('Enter')
  await readableFace(false)
  await expect(front).toBeFocused()
})
test('English recall stays on this card, outside AI, browser storage, and mistake records', async ({
  page,
}) => {
  const calls = await fixtures(page)
  const sentence = 'My isolated draft mentions intensity change.'
  await page.goto('/courses/vision?view=flashcards')
  await page.getByRole('button', { name: '英文试答' }).click()
  const field = page.getByRole('textbox', { name: '英文试答' })
  await expect(field).toBeFocused()
  await field.fill(sentence)
  await field.press('ArrowLeft')
  await field.press('Escape')
  await expect(page.getByRole('button', { name: '修改试答' })).toBeFocused()
  await page.getByRole('button', { name: '修改试答' }).click()
  await expect(field).toHaveValue(sentence)
  expect(calls.filter((c) => c.path.endsWith('/translate') || c.method === 'POST')).toHaveLength(0)
  await field.press('Control+Enter')
  await expect(page.locator('.draft-compare p')).toHaveText(sentence)
  await expect(page.locator('.parallel-zh .parallel-body')).toHaveText('边缘')
  await page.locator('.deck-return').click()
  await expect(field).toHaveValue(sentence)
  await page.getByText('查看答案').click()
  await page.getByText('没记住').click()
  await expect(page.locator('.deck-mcq')).toBeVisible()
  await page.getByText('上一张').click()
  await page.getByRole('button', { name: '英文试答' }).click()
  await expect(field).toHaveValue('')
  await field.fill(sentence)
  await page.getByRole('button', { name: '重新开始' }).click()
  await page.getByRole('button', { name: '英文试答' }).click()
  await expect(field).toHaveValue('')
  expect(JSON.stringify(calls)).not.toContain(sentence)
  expect(await page.evaluate(() => JSON.stringify([sessionStorage, localStorage]))).not.toContain(sentence)
})
test('prompt help by the progress meter never requests or exposes an answer before a flip', async ({
  page,
}) => {
  const calls = await fixtures(page)
  await page.goto('/courses/vision?view=flashcards')
  const button = page.getByRole('button', { name: '显示中文翻译' })
  await expect(button).toBeInViewport()
  await button.click()
  await expect(page.locator('.parallel-question')).toHaveText('索贝尔滤波器检测什么？')
  await expect(page.locator('.parallel-answer')).toHaveCount(0)
  await expect(page.getByText('Edges', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '隐藏翻译' }).click()
  await button.click()
  expect(calls.filter((c) => c.path.endsWith('/translate')).map((c) => c.body)).toEqual([
    { texts: ['What does a Sobel filter detect?'], target_lang: 'zh' },
  ])
  await page.getByText('查看答案').click()
  await expect(page.getByText('边缘', { exact: true })).toBeVisible()
  await expect(page.locator('.parallel-question')).toBeVisible()
  await page.getByText('记住了', { exact: true }).click()
  await expect(page.locator('.parallel-question')).toHaveCount(0)
})
test('an English card only requests a translation on reveal, retries the missing side and resumes at the next card', async ({
  page,
}) => {
  let translates = 0
  const calls = await fixtures(page, {
    override(route, call) {
      if (call.path.endsWith('/translate') && ++translates === 1)
        return route.fulfill({ json: { translations: ['Edges'] } })
    },
  })
  await page.goto('/courses/vision?view=flashcards')
  await expect(page.locator('.deck-prompt')).toContainText('Sobel')
  await expect(page.locator('.parallel-answer')).toHaveCount(0)
  expect(translates).toBe(0)
  await page.getByText('查看答案').click()
  await expect(page.getByText('Edges', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '重新翻译' }).click()
  await expect(page.locator('.parallel-zh .parallel-body')).toHaveText('边缘')
  await page.locator('.deck-return').click()
  await page.getByText('查看答案').click()
  await expect(page.locator('.parallel-zh .parallel-body')).toHaveText('边缘')
  expect(translates).toBe(2)
  await page.getByText('记住了', { exact: true }).click()
  await expect(page.getByText('Two', { exact: true })).toBeVisible()
  await page.goto('/dashboard')
  const resume = page.locator('.can-resume')
  await expect(resume).toContainText('2 / 2')
  await resume.click()
  await page.getByText('Two', { exact: true }).click()
  await expect(page.getByText('行与列。')).toBeVisible()
  await expect(page.getByText('Rows and columns.')).toBeVisible()
  await expect(page.locator('.parallel-choice')).toContainText('二维')
  expect(calls.filter((c) => c.path.endsWith('/translate')).at(-1)?.body).toMatchObject({
    texts: ['Two', 'Rows and columns.'],
    target_lang: 'zh',
  })
  expect(calls.filter((c) => c.method === 'POST' && !c.path.endsWith('/translate'))).toHaveLength(0)
  const metadata = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('exam:continue'))
      .map((k) => localStorage.getItem(k)),
  )
  expect(JSON.stringify(metadata)).not.toMatch(/Sobel|Edges|Rows|columns|边缘/)
})

test('a Chinese card gets English feedback even with the English interface, and a native pair makes no call', async ({
  page,
}) => {
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path.endsWith('/outputs'))
        return route.fulfill({
          json: [
            {
              id: 13,
              course_id: 'vision',
              created_at: '2026-03-01',
              content: JSON.stringify([
                { type: 'vocab', front: '检测目标', back: '边缘' },
                { type: 'vocab', front: 'Gradient', back: '【English】Rate of change. 【中文】变化率。' },
              ]),
            },
          ],
        })
      if (path.endsWith('/translate')) return route.fulfill({ json: { translations: ['Edges'] } })
    },
  })
  await page.addInitScript(() => localStorage.setItem('ui_lang', 'en'))
  await page.goto('/courses/vision?view=flashcards')
  await page.locator('.term-front').click()
  await expect(page.locator('.parallel-en .parallel-body')).toHaveText('Edges')
  await expect(page.locator('.parallel-zh .parallel-body')).toHaveText('边缘')
  await page.locator('.deck-buttons .primary').click()
  await page.locator('.term-front').click()
  await expect(page.getByText('Rate of change.')).toBeVisible()
  await expect(page.getByText('变化率。')).toBeVisible()
  expect(calls.filter((c) => c.path.endsWith('/translate')).map((c) => c.body)).toEqual([
    { texts: ['边缘'], target_lang: 'en' },
  ])
})

test('return to an unfinished unlocked paper with no submit, unlock or translation on open', async ({
  page,
}) => {
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path.endsWith('/past-exams'))
        return route.fulfill({
          json: [
            {
              artifact_id: 51,
              file_name: 'Study paper',
              question_count: 1,
              created_at: '2026-01-05',
              is_unlocked: true,
            },
          ],
        })
      if (path.endsWith('/questions'))
        return route.fulfill({
          json: {
            total: 1,
            questions: [
              {
                id: 2,
                course_id: 'vision',
                question_index: 1,
                source_type: 'past_exam',
                question_type: 'short_answer',
                question_text: 'Explain the gradient.',
                correct_answer: 'The rate of change.',
              },
            ],
          },
        })
    },
  })
  await page.goto('/courses/vision?view=quiz')
  await page.getByText('开始作答').click()
  await page.getByLabel('你的答案').fill('Private attempt')
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(sessionStorage).some(
          (k) => k.startsWith('exam:attempt:') && sessionStorage[k].includes('Private attempt'),
        ),
      ),
    )
    .toBeTruthy()
  await page.goto('/dashboard')
  await page.locator('.can-resume').click()
  await expect(page.getByLabel('你的答案')).toHaveValue('Private attempt')
  await expect(page.getByText('The rate of change.')).toHaveCount(0)
  expect(calls.filter((c) => c.method === 'POST')).toEqual([])
})

test('calendar export keeps both course names and does not create a remote event', async ({ page }) => {
  const calls = await fixtures(page)
  await page.goto('/dashboard')
  await expect(page.locator('.today-exam')).toContainText('悉尼')
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.calendar-download').click(),
  ])
  expect(file.suggestedFilename()).toBe('COMP9517-exam.ics')
  const data = await (await import('node:fs/promises')).readFile(await file.path(), 'utf8')
  expect(data.replace(/\r\n /g, '')).toContain('SUMMARY:COMP9517 · Computer Vision · 计算机视觉')
  expect(data).toContain('DTSTART:')
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
})

test('the exam list combines only upcoming enrolled exams, keeping date-only entries and course-specific plans', async ({
  page,
}) => {
  const courses = [
    { id: 'ml', code: 'COMP9417', name: 'Machine Learning', exam_date: '2099-01-03' },
    { id: 'vision', code: 'COMP9517', name: '计算机视觉', exam_date: '2098-12-29T09:00:00+11:00' },
    { id: 'alg', code: 'COMP9024', name: '数据结构', exam_date: '2098-12-28T09:00:00+11:00' },
  ]
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path === '/courses') return route.fulfill({ json: courses })
    },
  })
  await page.goto('/dashboard')
  const open = page.getByRole('button', { name: '全部 2 场' })
  await open.click()
  const dialog = page.getByRole('dialog', { name: '考试安排' })
  const rows = dialog.locator('li')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('COMP9517')
  await expect(rows.last()).toContainText('COMP9417')
  await expect(rows.last()).toContainText('Machine Learning')
  await expect(rows.last()).toContainText('机器学习')
  await expect(rows.last()).toContainText('开考时间待定')
  await expect(rows.last()).not.toContainText('00:00')
  await expect(rows.first().locator('time')).toContainText('悉尼 09:00')
  const read = async (label: string) => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: label }).click(),
    ])
    return (await (await import('node:fs/promises')).readFile(await download.path(), 'utf8')).replace(
      /\r\n /g,
      '',
    )
  }
  const all = await read('下载全部考试日历 (.ics)')
  expect(all.match(/BEGIN:VCALENDAR/g)).toHaveLength(1)
  expect(all.match(/BEGIN:VEVENT/g)).toHaveLength(2)
  expect(all.match(/END:VEVENT/g)).toHaveLength(2)
  expect(all).toContain('DTSTART:20981228T220000Z')
  expect(all).toContain('DTSTART;VALUE=DATE:20990103')
  expect(all).not.toContain('COMP9024')
  const ml = await read('下载考试日历 · COMP9417')
  expect(ml.match(/BEGIN:VEVENT/g)).toHaveLength(1)
  expect(ml).toContain('SUMMARY:COMP9417 · Machine Learning · 机器学习')
  expect(all).toContain(ml.match(/^UID:.+/m)![0])
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await open.click()
  await rows.last().getByRole('link', { name: '查看复习计划 · COMP9417' }).click()
  await expect(page).toHaveURL(/courses\/ml\?view=planner/)
})
