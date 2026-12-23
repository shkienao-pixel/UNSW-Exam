import { test, expect, fixtures, capture } from './fixture'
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

test('a guest reads the public handout, recalls in English, reviews a cited page and retries without a purchase', async ({
  page,
}) => {
  const calls = await fixtures(page, { guest: true })
  await page.route('**/sobel-lab.pdf', (route) => route.continue())
  await page.goto('/library')
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  const link = (name: string) => page.getByRole('link', { name, exact: true })
  await expect(page.getByText('The Sobel operator', { exact: true })).toBeVisible()
  await capture(page, 'guest-library')
  await btn('阅读示例讲义').click()
  const pdf = page.locator('.pdf-text')
  await expect(pdf).toContainText('The Sobel operator')
  await btn('下一页讲义').click()
  await expect(pdf).toContainText('垂直于局部边缘')
  await capture(page, 'guest-pdf')
  await link('开始练闪卡').click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(page.getByText('What does the Sobel operator estimate?', { exact: true })).toBeVisible()
  await btn('英文试答').click()
  await page.getByLabel('英文试答').fill('It estimates first derivatives of intensity.')
  await btn('查看答案').click()
  await expect(page.locator('.term-back .parallel-zh')).toContainText('一阶偏导数')
  await btn('记住了').click()
  await page.getByText('向右', { exact: true }).click()
  await btn('下一张').click()
  await btn('查看答案').click()
  await btn('记住了').click()
  await link('做随堂练习').click()
  await expect(page.locator('article.question-body')).toHaveCount(3)
  const row = (n: number) => page.locator('article.question-body').nth(n)
  const choose = (n: number, i: number) => row(n).locator('.choices button').nth(i).click()
  await choose(0, 0)
  await expect(row(0).locator('.parallel-zh').last()).toContainText('水平方向')
  await expect(row(0).locator('.parallel-en').last()).toContainText('horizontal')
  await row(0).getByText('回看讲义第 1 页').click()
  await expect(pdf).toContainText('The Sobel operator')
  await btn('返回练习').click()
  await choose(1, 2)
  await btn('回看讲义第 2 页').click()
  await expect(pdf).toContainText('垂直于局部边缘')
  await btn('返回练习').click()
  await choose(2, 3)
  await expect(row(2).locator('.parallel-zh')).toContainText('梯度幅值')
  await btn('只练错题').click()
  await expect(page.locator('article.question-body')).toHaveCount(1)
  await choose(0, 1)
  await expect(page.getByText('这一轮全对！')).toBeVisible()
  await link('查看复习清单').click()
  await expect(page.getByText('已完成 0 / 3')).toBeVisible()
  for (const c of await page.getByRole('checkbox').all()) await c.check()
  await expect(page.getByText('本次复习完成')).toBeVisible()
  await page.reload()
  await expect(page.getByText('本次复习完成')).toBeVisible()
  await capture(page, 'guest-plan')
  expect(
    calls.filter(
      (c) =>
        c.method !== 'GET' ||
        /\/(artifacts|planner|generate|outputs|mistakes|credits|enrollments)\b/.test(c.path),
    ),
  ).toEqual([])
})

test('guest demo keeps past dates out of the dashboard and gives a real exercise before account-only features', async ({
  page,
  isMobile,
}) => {
  const calls = await fixtures(page, {
    guest: true,
    override: (route, { path }) => {
      if (path === '/courses')
        return route.fulfill({
          json: [{ id: 'vision', code: 'COMP9517', name: '计算机视觉', exam_date: '2025-01-01T00:00:00Z' }],
        })
    },
  })
  if (isMobile) await page.setViewportSize({ width: 320, height: 740 })
  await page.addInitScript(() => localStorage.setItem('ui_lang', 'en'))
  await page.goto('/dashboard')
  await expect(page.getByText('Study flashcards', { exact: true })).toBeVisible()
  await expect(page.getByText('Exam finished')).toHaveCount(0)
  await capture(page, 'guest-catalog')
  await page.goto('/courses/vision?view=resources')
  await expect(page.getByRole('button', { name: 'Read sample PDF' })).toBeVisible()
  await capture(page, 'guest-library-en')
  await page.goto('/courses/vision?view=quiz')
  await expect(page.locator('article.question-body')).toHaveCount(3)
  await expect(page.getByText('Exam finished')).toHaveCount(0)
  await capture(page, 'guest-practice-en')
  await page.getByRole('button', { name: 'Mock exams', exact: true }).click()
  await expect(page.getByText('Sign up to generate mock exams')).toBeVisible()
  await page.getByRole('link', { name: 'Try the sample quiz' }).click()
  await expect(page.locator('article.question-body')).toHaveCount(3)
  expect(calls.filter((c) => c.method !== 'GET' || c.path.includes('/artifacts'))).toEqual([])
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
  await expect(page.locator('.can-resume .continue-ring')).toHaveCount(0)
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
  await expect(resume.locator('.continue-ring circle').last()).toHaveAttribute('stroke-dashoffset', '50')
  await expect(resume.locator('.today-forward svg')).toHaveCSS('width', '18px')
  await expect(resume.locator('.resume-play')).toBeVisible()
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
  await expect(page.locator('.can-resume .resume-play, .can-resume .continue-ring')).toHaveCount(0)
  await expect(page.locator('.can-resume .today-symbol svg')).toBeVisible()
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
