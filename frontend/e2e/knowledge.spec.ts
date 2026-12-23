import { pick } from './pick'
import { capture, expect, fixtures, test } from './fixture'
const summary = '/courses/vision?view=course-summary'
const doc = {
  format: 'summary_v1',
  title: '图像滤波与边缘检测',
  overview: '从局部像素的变化中找到物体轮廓。',
  sections: [
    {
      heading: '梯度与 Sobel 算子',
      content: '梯度的方向指向灰度增加最快的方向。',
      exam_weight: 'high',
      key_terms: [{ term: 'Sobel', definition: '在两个方向上分别计算差分。' }],
      formulas: ['G = \\sqrt{G_x^2 + G_y^2}'],
      exam_tips: ['注意求平方和后开方。'],
    },
    { heading: '高斯平滑', content: '抑制高频噪声。', exam_weight: 'medium' },
  ],
  quick_recap: '梯度和噪声之间需要权衡。',
  likely_exam_questions: ['为什么先平滑再做边缘检测？'],
}

test('published guide loads only after a confirmed unlock at the server price', async ({ page }) => {
  let unlocked = false
  const calls = await fixtures(page, {
    override: (route, { path }) => {
      if (path.endsWith('/summary/status'))
        return route.fulfill({ json: { status: unlocked ? 'unlocked' : 'locked', credits_required: 318 } })
      if (path.endsWith('/summary/unlock')) {
        unlocked = true
        return route.fulfill({ json: { ok: true, already_unlocked: false } })
      }
      if (path.endsWith('/summary')) return route.fulfill({ json: { content_json: doc } })
    },
  })
  await page.goto(summary)
  await page.getByRole('button', { name: /解锁 · 318/ }).click()
  expect(calls.some((c) => c.path.endsWith('/summary'))).toBe(false)
  await page.getByRole('dialog').getByRole('button', { name: '确认' }).click()
  await expect(page.locator('.katex').first()).toBeVisible()
  await page.getByText('Sobel', { exact: true }).click()
  await expect(page.getByText('在两个方向上分别计算差分。')).toBeVisible()
  await capture(page, 'knowledge')
  await page.getByRole('button', { name: '全部展开' }).click()
  await expect(page.getByText('抑制高频噪声。')).toBeVisible()
  await page.reload()
  await expect(page.getByText(doc.title)).toBeVisible()
  expect(calls.filter((c) => c.path.endsWith('/unlock'))).toHaveLength(1)
})

test('rich HTML produces a usable table of contents without executable content', async ({ page }) => {
  const content =
    '<h1>Overview</h1><h2>Repeated</h2><h2>Repeated</h2><p>Safe text</p><form><input autofocus></form><img onerror="window.injected=true" alt="test" src="bad"><a href="javascript:window.injected=true">Bad link</a><script>window.injected=true</script><iframe src="https://files.example.test/x"></iframe>'
  await fixtures(page, {
    override: (route, { path }) => {
      if (path.endsWith('/summary/status'))
        return route.fulfill({ json: { status: 'unlocked', credits_required: 300 } })
      if (path.endsWith('/summary'))
        return route.fulfill({ json: { content_json: { format: 'html', content } } })
    },
  })
  await page.goto(summary)
  await expect(page.getByText('Safe text')).toBeVisible()
  await expect(
    page.locator(
      '.guide-prose iframe,.guide-prose input,.guide-prose [onerror],.guide-prose script,.guide-prose a[href^="javascript:"]',
    ),
  ).toHaveCount(0)
  expect(await page.evaluate(() => Reflect.get(window, 'injected'))).toBeUndefined()
  if (page.viewportSize()!.width < 700) await pick(page.getByLabel('跳转到章节'), '2')
  else await page.locator('.guide-toc button[data-level]').last().click()
  await expect(page.locator('.guide-prose h2').last()).toBeFocused()
})

test('outline plans, details, review dates and batch completion', async ({ page }) => {
  const calls = await fixtures(page, {
    override: (route, { path, method, body }) => {
      const json = (value: unknown) => route.fulfill({ json: value })
      if (path.endsWith('/outline/status')) return json({ status: 'unlocked', credits_required: 300 })
      if (path.endsWith('/outline'))
        return json({
          content_json: {
            weeks: [
              {
                week: 1,
                title: '基础',
                title_en: 'Foundations',
                title_zh: '基础',
                nodes: [
                  { id: 'color', title: '颜色空间', title_zh: '颜色空间', title_en: 'Colour spaces' },
                  { id: 'blur', title: '高斯模糊', title_zh: '高斯模糊', title_en: 'Gaussian blur' },
                ],
              },
            ],
          },
        })
      if (path.endsWith('/review/progress'))
        return json(
          method === 'GET' ? [] : { ok: true, updated: (body as { updates: unknown[] }).updates.length },
        )
      if (path.endsWith('/review/settings'))
        return json(method === 'GET' ? { course_id: 'vision', exam_at: null, review_start_at: null } : body)
      if (path.endsWith('/review/today-plan'))
        return json({ node_ids: ['color'], remaining_days: 8, total_undone: 3, target_count: 1 })
    },
  })
  await page.goto('/courses/vision?view=outline')
  const read = page.getByRole('button', { name: '中英对照' })
  await read.click()
  await expect(page.locator('.outline-tree')).toContainText('Week 1 · Foundations')
  await expect(page.getByText('Colour spaces', { exact: true })).toBeVisible()
  await read.click()
  await expect(page.locator('.outline-tree')).not.toContainText('Gaussian blur')
  expect(calls.some((c) => c.path.endsWith('/translate'))).toBe(false)
  await page.getByRole('button', { name: /颜色空间/ }).click()
  const dialog = page.getByRole('dialog')
  await pick(dialog.getByLabel('学习状态'), 'learned')
  await pick(dialog.getByLabel('优先级'), 'high')
  await dialog.getByLabel('预计分钟').fill('18')
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.getByText('优先级高')).toBeVisible()
  await page.getByRole('button', { name: '设置时间' }).click()
  await dialog.getByLabel('考试时间').click()
  const calendar = page.getByRole('dialog', { name: '考试时间' })
  await calendar.getByLabel('日期', { exact: true }).fill('2030-02-08')
  await calendar.getByLabel('时间', { exact: true }).fill('17:15')
  await calendar.getByRole('button', { name: '确定' }).click()
  await expect(dialog).toContainText('2030-02-08')
  await expect(dialog).toContainText('17:15')
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.getByText(/个人考试时间/)).toBeVisible()
  await capture(page, 'outline')
  await page.getByRole('checkbox', { name: /Week 1/ }).click()
  await dialog.getByRole('button', { name: '全部完成' }).click()
  await expect(page.getByText('复习进度 · 3 / 3')).toBeVisible()
  expect(
    calls.filter((c) => c.method === 'POST' && c.path.endsWith('/review/progress')).at(-1)?.body,
  ).toEqual({
    course_id: 'vision',
    updates: ['week_1', 'color', 'blur'].map((node_id) => ({ node_id, done: true })),
  })
})

test('published paired chapters default to both languages and retain the same formula and navigation', async ({
  page,
}) => {
  const published = {
    ...doc,
    title_en: 'Image filtering',
    title_zh: '图像滤波',
    sections: [
      {
        ...doc.sections[0],
        heading_en: 'Gradient',
        heading_zh: '梯度',
        content_en: 'Points in the direction of steepest intensity increase.',
        content_zh: '梯度指向灰度增加最快的方向。',
        key_terms: [{ term: 'Sobel', definition_zh: '估计导数。', definition_en: 'Estimates derivatives.' }],
      },
    ],
  }
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path.endsWith('/summary/status'))
        return route.fulfill({ json: { status: 'unlocked', credits_required: 300 } })
      if (path.endsWith('/summary')) return route.fulfill({ json: { content_json: published } })
    },
  })
  await page.goto('/courses/vision?view=course-summary')
  const chapter = page.locator('.guide-chapter')
  await expect(chapter).toContainText('steepest intensity')
  await expect(chapter).toContainText('梯度指向灰度')
  await chapter.getByText('Sobel', { exact: true }).click()
  await expect(chapter).toContainText('Estimates derivatives.')
  await expect(chapter).toContainText('估计导数。')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await expect(chapter).not.toContainText('梯度指向灰度')
  await expect(chapter).toContainText('steepest intensity')
  await page.getByRole('button', { name: '双语对照' }).click()
  await expect(chapter).toContainText('梯度指向灰度')
  expect(calls.filter((c) => c.path.endsWith('/translate'))).toHaveLength(0)
})
