import { pick } from './pick'
import { test, expect, fixtures, capture } from './fixture'

test('the tab and home screen icons decode and the root favicon matches', async ({ page, request }) => {
  await fixtures(page, { signedIn: false })
  await page.goto('/')
  const sizes = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"]').evaluateAll((links) =>
    Promise.all(
      links.map(async (link) => {
        const image = new Image()
        image.src = (link as HTMLLinkElement).href
        await image.decode()
        return [new URL(image.src).pathname, image.naturalWidth, image.naturalHeight]
      }),
    ),
  )
  expect(sizes).toContainEqual(['/icons/exam-master-32.png', 32, 32])
  expect(sizes).toContainEqual(['/apple-touch-icon.png', 180, 180])
  // Playwright aborts unversioned favicon requests when page routing is active.
  const href = await page.locator('link[rel="icon"][type="image/x-icon"]').getAttribute('href')
  const fallback = await request.get('/favicon.ico')
  expect(fallback.ok()).toBe(true)
  expect(await fallback.body()).toEqual(await (await request.get(href!)).body())
})

test('guest enters from the landing, flips and scores a local set without server writes', async ({
  page,
}) => {
  const calls = await fixtures(page, { guest: true, signedIn: false })
  await page.goto('/')
  await page.getByText('翻看答案').click()
  await expect(page.getByText('返回问题')).toBeVisible()
  await page.getByText('体验示例课程').click()
  await page.locator('main').getByText('开始练闪卡').click()
  await expect(page.getByText(/仅在本页练习/)).toBeVisible()
  await page.keyboard.press('Space')
  await page.getByText('记住了', { exact: true }).click()
  await page.getByText('向右', { exact: true }).click()
  await page.getByText('下一张', { exact: true }).click()
  await page.getByText('查看答案').click()
  await page.getByText('没记住').click()
  await expect(page.getByText('67%')).toBeVisible()
  expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/auth/guest-token'])
})

test('registration, OTP and sign in', async ({ page }) => {
  const calls = await fixtures(page, { signedIn: false })
  await page.goto('/register')
  await page.getByLabel('邮箱').fill('learner@example.test')
  await page.getByLabel('邀请码').fill('demo')
  await page.locator('#password').fill('example-pwd')
  await page.locator('#confirm').fill('example-pwd')
  await page.getByRole('button', { name: '注册', exact: true }).click()
  await page.getByLabel('验证码').fill('1234 5678')
  await page.getByText('验证并登录').click()
  await expect(page.getByRole('heading', { name: '我的课程' })).toBeVisible()
  expect(calls.find((c) => c.path === '/auth/verify-otp')?.body).toMatchObject({ token: '12345678' })
})

test('course covers follow the system theme without hiding either course title or changing the link', async ({
  page,
}) => {
  const examples = [
    ['COMP 9517', 'vision'],
    ['COMP9417', 'learning'],
    ['COMP9024', 'data'],
    ['MATH1151', 'paper'],
  ]
  const courses = examples.map(([code, id]) => ({ code, id, name: code }))
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path === '/courses') return route.fulfill({ json: courses })
      if (path === '/enrollments/status')
        return route.fulfill({
          json: {
            current_term: 'T3',
            current_year: 2026,
            enrolled_course_ids: courses.map((c) => c.id),
            slots_used: courses.length,
            slots_remaining: 0,
            max_per_term: 4,
            enrollment_cost: 100,
          },
        })
    },
  })
  await page.goto('/dashboard')
  const cards = page.locator('.course-tile')
  await expect(cards).toHaveCount(courses.length)
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    for (const [code, id] of examples) {
      const card = cards.filter({ hasText: code })
      await card.scrollIntoViewIfNeeded()
      const art = card.locator('.course-art img')
      const asset = '/course-' + id + (colorScheme === 'dark' ? '-dark' : '') + '.webp'
      await expect
        .poll(() =>
          art.evaluate(
            (img: HTMLImageElement) =>
              img.complete && img.naturalWidth > 0 && new URL(img.currentSrc).pathname,
          ),
        )
        .toBe(asset)
      await expect(art).toHaveAttribute('alt', '')
      await expect(card.locator('[lang="en"]')).toBeVisible()
      await expect(card.locator('[lang="zh-CN"]')).toBeVisible()
      await expect(card).toHaveAttribute('href', `/courses/${id}?view=flashcards`)
      expect(await card.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
    }
    await capture(page, `course-covers-${colorScheme}`)
  }
  await page.getByRole('searchbox').fill('计算机视觉')
  await expect(cards).toHaveCount(1)
  await expect(cards.locator('.focus-frame')).toBeVisible()
  await cards.press('Enter')
  await expect(page).toHaveURL(/courses\/vision/)
  expect(calls.filter((c) => c.method !== 'GET')).toEqual([])
})

test('term enrollment and search', async ({ page }) => {
  const calls = await fixtures(page)
  await page.goto('/dashboard')
  await expect(page.getByText(/已选 2/)).toBeVisible()
  await capture(page, 'dashboard')
  await page.getByRole('searchbox').fill('9024')
  await page.getByRole('button', { name: '选课', exact: true }).click()
  await expect(page.getByText('100 积分', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '确认选课' }).click()
  await expect(page.getByText(/已选 3/)).toBeVisible()
  expect(calls.filter((c) => c.path === '/enrollments')).toHaveLength(1)
})

test('save a forgotten word, go back and mark mastered, keep a unique score', async ({ page }) => {
  const calls = await fixtures(page)
  await page.goto('/courses/vision?view=flashcards')
  await page.getByText('查看答案').click()
  await page.getByText('没记住').click()
  await expect(page.getByText('已加入错题本')).toBeVisible()
  await page.getByText('上一张').click()
  await page.getByText('查看答案').click()
  await page.getByText('记住了', { exact: true }).click()
  await expect(page.getByText('已标记为掌握')).toBeVisible()
  await capture(page, 'flashcards')
  await page.getByText('Two', { exact: true }).click()
  await page.getByRole('button', { name: '完成' }).click()
  await expect(page.getByText('100%')).toBeVisible()
  expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1)
})

test('catalog upload, edit, filter and preview after confirmed unlock', async ({ page }) => {
  const calls = await fixtures(page)
  await page.goto('/courses/vision?view=resources')
  await expect(page.getByText('Revision.pdf')).toBeVisible()
  await capture(page, 'library')
  await page.getByRole('button', { name: '上传文件' }).click()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'Notes.txt', mimeType: 'text/plain', buffer: Buffer.from('example') })
  await expect(page.getByText('审核中')).toBeVisible()
  await page.getByRole('button', { name: /修改分类 Week/ }).click()
  await pick(page.getByRole('dialog').getByRole('combobox'), 'assignment')
  await page.getByRole('button', { name: '保存' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('searchbox').fill('Revision')
  await page.getByText('解锁 · 50').click()
  await page.getByRole('button', { name: '确认解锁' }).click()
  await page.getByRole('button', { name: '预览' }).click()
  await expect(page.locator('iframe')).toHaveAttribute('title', 'Revision.pdf')
  await page.keyboard.press('Escape')
  expect(calls.filter((c) => c.path.endsWith('/unlock'))).toHaveLength(1)
})

test('bulk unlock requires confirmation and refreshes the library', async ({ page }) => {
  const calls = await fixtures(page)
  await page.goto('/courses/vision?view=resources')
  await page.getByText(/解锁全部/).click()
  await page.keyboard.press('Escape')
  expect(calls.filter((c) => c.path.endsWith('/unlock-all'))).toHaveLength(0)
  await page.getByText(/解锁全部/).click()
  await page.getByRole('button', { name: '确认解锁' }).click()
  await expect(page.getByRole('button', { name: '预览' })).toHaveCount(2)
  await expect(page.getByText(/解锁全部/)).toHaveCount(0)
  expect(calls.filter((c) => c.path.endsWith('/unlock-all'))).toHaveLength(1)
})

test('generation confirmation, background job, output history', async ({ page }) => {
  const calls = await fixtures(page)
  await page.goto('/courses/vision?view=flashcards')
  await page.getByRole('button', { name: /生成新一组/ }).click()
  await page.getByRole('button', { name: '确认生成' }).click()
  await expect(page.locator('.generation-ready')).toContainText('新题已生成')
  await expect(page.locator('.job-shelf .done')).toHaveCount(0)
  await page.getByRole('combobox', { name: '历史记录' }).click()
  const records = page.getByRole('listbox', { name: '历史记录' })
  await expect(records.getByRole('option')).toHaveCount(2)
  await expect(records.getByRole('option', { selected: true })).toHaveCount(1)
  await page.keyboard.press('Escape')
  expect(calls.filter((c) => c.path.endsWith('generate/flashcards'))).toHaveLength(1)
})
