import { capture, expect, fixtures, test } from './fixture'
const base = {
  course_id: 'vision',
  mistake_status: 'active',
  source_type: 'past_exam',
  created_at: '2026-01-01T01:00:00Z',
}
const questions = [
  {
    ...base,
    question_id: 1,
    question_type: 'mcq',
    question_text: 'Which filter detects edges?',
    correct_answer: 'C',
    options: ['Gaussian', 'Mean', 'Sobel', 'Median'],
    user_answer: 'A',
    explanation: 'Sobel estimates the gradient.',
  },
  {
    ...base,
    question_id: 2,
    question_type: 'short_answer',
    question_text: 'What is erosion?',
    correct_answer: 'A morphological operation.',
  },
]
const cards = [
  {
    ...base,
    id: 6,
    course_id: 'ml',
    card_front: 'Define overfitting',
    card_back: 'Learning training noise.',
  },
]

test('a review session keeps its questions as mastered rows leave the list', async ({ page }) => {
  const calls = await fixtures(page, {
    override: (route, { path }) => {
      if (path === '/courses/vision/exam/mistakes') return route.fulfill({ json: questions })
      if (path.endsWith('/master')) return route.fulfill({ json: { ok: true } })
    },
  })
  await page.goto('/courses/vision?view=mistakes')
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await btn('重练错题').click()
  await page.getByRole('button', { name: /Sobel/ }).click()
  await expect(page.getByText('回答正确，已掌握')).toBeVisible()
  await btn('下一题').click()
  await expect(page.getByText('What is erosion?')).toBeVisible()
  await btn('查看答案').click()
  await btn('还需复习').click()
  await expect(page.getByText('已掌握 1 题，还有 1 题待复习。')).toBeVisible()
  await btn('返回错题本').click()
  await page.getByRole('button', { name: '全部 2' }).click()
  await page.getByRole('button', { name: /Which filter/ }).click()
  await expect(page.getByText('Sobel estimates the gradient.')).toBeVisible()
  expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.path)).toEqual(['/exam/mistakes/1/master'])
  await capture(page, 'mistakes')
})

test('global card changes use the actual course and only reflect confirmed writes', async ({ page }) => {
  let fail = true
  const calls = await fixtures(page, {
    override: (route, { path, method }) => {
      if (path === '/flashcard-mistakes') return route.fulfill({ json: cards })
      if (path === '/courses/ml/flashcard-mistakes/6') {
        if (method === 'PATCH' && fail) {
          fail = false
          return route.fulfill({ status: 503, json: { detail: 'Retry the update' } })
        }
        return route.fulfill({ json: { ok: true } })
      }
    },
  })
  await page.goto('/mistakes')
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await btn('闪卡 1').click()
  await page.getByText('Define overfitting').click()
  await btn('标为已掌握').click()
  await expect(page.getByText('服务暂时不可用，请稍后重试')).toBeVisible()
  await btn('标为已掌握').click()
  await btn('已掌握 1').click()
  await btn('移出错题本').click()
  await page.getByRole('dialog').getByRole('button', { name: '移出', exact: true }).click()
  await expect(page.getByText('还没有闪卡错题')).toBeVisible()
  expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual([
    '/courses/ml/flashcard-mistakes/6',
  ])
})

const plan = {
  blueprint_exists: true,
  today: '2026-04-01',
  exam_date: '2026-04-03',
  remaining_days: 2,
  stats: { total_kp: 2, total_paper: 1, done_kp: 0, done_paper: 0 },
  days: [
    {
      day_number: 1,
      date: '2026-04-01',
      is_today: true,
      knowledge_points: [
        { title: '边缘检测和梯度算子', id: 'k1', topic: 'Week 1', done: false },
        { title: '相机成像与坐标变换', id: 'k2', done: false },
      ],
      papers: [{ title: '期末模拟卷 A', id: 'p1', done: false }],
    },
    { day_number: 2, date: '2026-04-02', is_today: false, knowledge_points: [], papers: [] },
  ],
}
test('one failed planner write rolls back only its own checkbox', async ({ page }) => {
  let fail = true
  await fixtures(page, {
    override: (route, { path, body }) => {
      if (path.endsWith('/planner')) return route.fulfill({ json: plan })
      if (path.endsWith('/toggle')) {
        if ((body as { item_id: string }).item_id === 'k1' && fail) {
          fail = false
          return new Promise<void>((resolve) => setTimeout(resolve, 450)).then(() =>
            route.fulfill({ status: 503, json: { detail: 'Try again later' } }),
          )
        }
        return route.fulfill({ json: { ok: true } })
      }
    },
  })
  await page.goto('/courses/vision?view=planner')
  const first = page.getByRole('checkbox', { name: /边缘检测/ })
  const second = page.getByRole('checkbox', { name: /相机/ })
  await first.click()
  await second.click()
  await expect(page.getByText('服务暂时不可用，请稍后重试')).toBeVisible()
  await expect(first).not.toBeChecked()
  await expect(second).toBeChecked()
  await expect(page.getByText('33%')).toBeVisible()
  await first.click()
  await expect(page.getByText('67%')).toBeVisible()
  await capture(page, 'planner')
  await page.getByRole('checkbox', { name: /期末/ }).click()
  await expect(page.getByText('已完成全部复习任务。')).toBeVisible()
  await first.click()
  await expect(page.getByText('67%')).toBeVisible()
})
test('planner distinguishes missing dates and unpublished plans', async ({ page }) => {
  let published = false
  await fixtures(page, {
    override: (route, { path }) => {
      if (path.endsWith('/planner'))
        return route.fulfill({ json: { ...plan, blueprint_exists: published, exam_date: null, days: [] } })
    },
  })
  await page.goto('/courses/vision?view=planner')
  await expect(page.getByText('课程复习计划尚未发布')).toBeVisible()
  published = true
  await page.reload()
  await expect(page.getByText('待设置考试日期')).toBeVisible()
})

test('restoring a completed topic redistributes it without changing another task', async ({ page }) => {
  let restored = false
  const old = plan.days[0].knowledge_points[0]
  await fixtures(page, {
    override: (route, { path, body }) => {
      if (path.endsWith('/planner')) {
        const params = new URL(route.request().url()).searchParams
        expect(params.get('time_zone')).toBeTruthy()
        if (restored) return route.fulfill({ json: plan })
        return route.fulfill({
          json: {
            ...plan,
            stats: { ...plan.stats, done_kp: 1 },
            completed: { knowledge_points: [{ ...old, done: true }], papers: [] },
            days: [{ ...plan.days[0], knowledge_points: plan.days[0].knowledge_points.slice(1) }],
          },
        })
      }
      if (path.endsWith('/planner/toggle')) {
        expect(body).toEqual({ item_type: 'kp', item_id: 'k1', done: false })
        restored = true
        return route.fulfill({ json: { ok: true } })
      }
    },
  })
  await page.goto('/courses/vision?view=planner')
  const previous = page.getByRole('button', { name: /此前完成的任务/ })
  await previous.click()
  const task = page.getByRole('checkbox', { name: /边缘检测/ })
  await expect(task).toBeChecked()
  await task.click()
  await expect(previous).toHaveCount(0)
  await expect(task).not.toBeChecked()
  await expect(page.getByRole('checkbox', { name: /相机/ })).not.toBeChecked()
})

test.describe('planner across the date line', () => {
  test.use({ timezoneId: 'America/Los_Angeles' })
  test('local day agrees with the campus time and only expanded tasks receive captions', async ({ page }) => {
    const moment = '2026-12-28T22:00:00Z'
    const translations: Record<string, string> = {
      边缘检测和梯度算子: 'Edge detection and gradient operators',
      相机成像与坐标变换: 'Image formation and coordinate transforms',
      '期末模拟卷 A': 'Mock final A',
    }
    const calls = await fixtures(page, {
      override(route, { path, body }) {
        const json = (value: unknown) => route.fulfill({ json: value })
        if (path === '/courses')
          return json([{ id: 'vision', code: 'COMP9517', name: '计算机视觉', exam_date: moment }])
        if (path.endsWith('/planner'))
          return json({
            ...plan,
            today: '2026-12-27',
            exam_date: '2026-12-28',
            remaining_days: 1,
            days: [
              { ...plan.days[0], date: '2026-12-27' },
              {
                ...plan.days[1],
                date: '2026-12-28',
                knowledge_points: [{ id: 'k3', title: '未展开的题目', done: false }],
              },
            ],
          })
        if (path.endsWith('/translate'))
          return json({ translations: (body as { texts: string[] }).texts.map((t) => translations[t]) })
      },
    })
    await page.addInitScript(() => localStorage.setItem('ui_lang', 'en'))
    await page.goto('/courses/vision?view=planner')
    await expect(page.locator('.plan-exam')).toContainText(/29 Dec.*Sydney 09:00/)
    await expect(page.locator('.plan-exam')).toContainText('Local 28 Dec 14:00')
    await expect(page.getByText('1 day left')).toBeVisible()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Download exam calendar/ }).click(),
    ])
    const file = await (await import('node:fs/promises')).readFile(await download.path(), 'utf8')
    expect(file).toContain('DTSTART:20261228T220000Z')
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    const bilingual = page.getByRole('button', { name: 'Bilingual' })
    await bilingual.click()
    const rows = page.locator('.plan-task')
    for (const [index, term] of Object.values(translations).entries()) {
      await rows.nth(index).scrollIntoViewIfNeeded()
      await expect(rows.nth(index)).toContainText(term)
    }
    await bilingual.click()
    await expect(page.locator('.plan-task .reading-line')).toHaveCount(0)
    await bilingual.click()
    await expect(rows.first()).toContainText('Edge detection')
    const posts = calls.filter((c) => c.method === 'POST')
    expect(posts.every((c) => c.path.endsWith('/vision/generate/translate'))).toBe(true)
    expect(posts.flatMap((c) => (c.body as { texts: string[] }).texts).sort()).toEqual(
      Object.keys(translations).sort(),
    )
    await expect(page.locator('.plan-task[aria-checked=true]')).toHaveCount(0)
  })
})
