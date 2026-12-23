import { test, fixtures, expect, capture, type Handler } from './fixture'

const first = {
  course_id: 'vision',
  question_type: 'mcq',
  source_type: 'past_exam',
  question_text: 'Which operator detects edges?',
  options: ['Sobel', 'Gaussian blur', 'Resizing', 'Pooling'],
  correct_answer: 'A',
  explanation: 'Sobel estimates the spatial gradient.',
  id: 101,
  question_index: 1,
}
const second = {
  ...first,
  id: 102,
  question_type: 'short_answer',
  question_text: 'Explain overfitting.',
  options: null,
  correct_answer: 'A loss of generalization.',
  explanation: 'Consider the validation set.',
  question_index: 2,
}
const papers: Handler = (route, call) => {
  const ok = (json: unknown) => route.fulfill({ json })
  const { path } = call
  if (path.endsWith('/past-exams'))
    return ok([
      {
        artifact_id: 19,
        file_name: 'Final Exam 2025 T2',
        question_count: 2,
        created_at: '2025-07-01',
        is_unlocked: false,
      },
    ])
  if (path.endsWith('/past/19/unlock')) return ok({ ok: true, newly_unlocked: true })
  if (path.endsWith('/questions')) return ok({ questions: [first, second], total: 2 })
  if (path.endsWith('/favorites/101')) return ok({ is_favorite: true })
  if (path.endsWith('/submit'))
    return ok({
      results: [
        { question_id: 101, is_correct: true, feedback: 'Correct.' },
        { question_id: 102, is_correct: null, feedback: 'Review required.' },
      ],
    })
  if (path.endsWith('/mock/sessions')) return ok([])
  if (path.endsWith('/mock/generate')) return ok({ session_id: 's1', job_id: 'm1' })
  if (path.endsWith('/jobs/m1')) return ok({ status: 'done' })
  if (path.endsWith('/outputs'))
    return ok([
      {
        id: 1,
        created_at: '2026-01-01',
        content: JSON.stringify({
          questions: [{ ...first, answer: 'A', question: first.question_text }],
          sources: [],
        }),
      },
    ])
  if (path.endsWith('/translate')) {
    const { texts } = call.body as { texts: string[] }

    const cn: Record<string, string> = {
      [first.question_text]: '哪个算子可以检测边缘？',
      Sobel: '索贝尔算子',
      'Gaussian blur': '高斯模糊',
      Resizing: '缩放',
      Pooling: '池化',
      [first.explanation]: '索贝尔算子估计空间梯度。',
      [second.question_text]: '请解释过拟合。',
      [second.correct_answer]: '泛化性能下降。',
      [second.explanation]: '请关注验证集。',
      'Review required.': '需要人工复核。',
      'Restored MCQ': '已恢复选择题',
      'Restored writing': '已恢复简答题',
    }
    return ok({ translations: texts.map((t) => cn[t]) })
  }
}

test('past paper unlock, flag, favorite, answer, submit, review and reset', async ({ page }) => {
  const calls = await fixtures(page, { override: papers })
  await page.goto('/courses/vision?view=quiz')
  await page.getByRole('button', { name: /解锁 · 150/ }).click()
  await page.getByRole('button', { name: '确认解锁' }).click()
  await page.getByRole('button', { name: '开始作答' }).click()
  await expect(page.getByText('Which operator detects edges?')).toBeVisible()
  await page.getByLabel('标记题目').click()
  await page.getByLabel('收藏题目').click()
  await page.getByText('Sobel', { exact: true }).click()
  await capture(page, 'exam')
  await page.getByText('下一题').click()
  await page.getByLabel('你的答案').fill('Memorizes noise')
  await page
    .getByRole('button', { name: /交卷批改/ })
    .last()
    .click()
  await expect(page.getByText(/已答 2 题/)).toBeVisible()
  await page.getByText('确认交卷').click()
  await expect(page.getByText('Review required.')).toBeVisible()
  await expect(page.getByText('需要人工复核。')).toBeVisible()
  await expect(page.getByText('泛化性能下降。')).toBeVisible()
  expect(
    calls
      .filter((c) => c.path.endsWith('/translate'))
      .every(({ body }) => !JSON.stringify(body).includes('Memorizes noise')),
  ).toBe(true)
  await capture(page, 'review')
  await page.getByText('逐题', { exact: true }).click()
  await page.getByText('重新作答').click()
  await expect(page.getByRole('button', { name: /交卷批改/ })).toBeDisabled()
  expect(calls.filter((c) => c.path.endsWith('/submit')).map((c) => c.body)).toEqual([
    {
      answers: [
        { question_id: 101, user_answer: 'A' },
        { question_id: 102, user_answer: 'Memorizes noise' },
      ],
    },
  ])
})

test('mock generation survives reload and does not bill twice', async ({ page }) => {
  const calls = await fixtures(page, { override: papers })
  await page.goto('/courses/vision?view=quiz&mode=mock')
  await page.getByRole('button', { name: /生成模拟卷/ }).click()
  await page.getByRole('button', { name: '确认生成' }).click()
  await expect(page.getByText(/试卷生成后会自动打开/)).toBeVisible()
  await page.reload()
  await expect(page.getByText('Which operator detects edges?')).toBeVisible()
  expect(calls.filter((c) => c.path.endsWith('/mock/generate'))).toHaveLength(1)
})

test('practice scoring and translation cache', async ({ page }) => {
  const calls = await fixtures(page, { override: papers })
  await page.goto('/courses/vision?view=quiz')
  await page.getByRole('button', { name: '随堂练习' }).click()
  await page.getByRole('button', { name: /Sobel/ }).click()
  await expect(page.getByText(/已答 1/)).toBeVisible()
  await page.getByText('显示中文翻译').click()
  await expect(page.getByText('哪个算子可以检测边缘？')).toBeVisible()
  await page.getByText('隐藏翻译').click()
  await page.getByText('显示中文翻译').click()
  const requests = calls.filter((c) => c.path.endsWith('/translate'))
  expect(requests).toHaveLength(2)
  expect(requests[0].body).toMatchObject({ texts: ['Sobel', first.explanation], target_lang: 'zh' })
  expect(requests[1].body).toMatchObject({
    texts: [first.question_text, ...first.options],
    target_lang: 'zh',
  })
})
test('question translation survives answering and only the revealed solution is translated', async ({
  page,
}) => {
  let attempts = 0
  const calls = await fixtures(page, {
    override(route, call) {
      if (call.path.endsWith('/translate') && ++attempts === 1)
        return route.fulfill({ json: { translations: ['incomplete'] } })
      return papers(route, call)
    },
  })
  await page.goto('/courses/vision?view=quiz&mode=practice')
  const translate = page.getByRole('button', { name: '显示中文翻译' })
  await translate.click()
  await expect(page.getByText('翻译未完成，原题已保留。')).toBeVisible()
  await expect(page.getByText('incomplete')).toHaveCount(0)
  await page.getByRole('button', { name: '重试翻译' }).click()
  await expect(page.getByText('哪个算子可以检测边缘？')).toBeVisible()
  await page.getByRole('button', { name: /Sobel/ }).click()
  await expect(page.getByText('哪个算子可以检测边缘？')).toBeVisible()
  await expect(page.getByText(first.explanation)).toBeVisible()
  await expect(page.getByText('索贝尔算子估计空间梯度。')).toBeVisible()
  const requests = calls.filter((call) => call.path.endsWith('/translate'))
  expect(requests).toHaveLength(3)
  expect(requests[2].body).toMatchObject({
    target_lang: 'zh',
    texts: ['Sobel', first.explanation],
  })
})

test('refresh during submission uses the server receipt, including the original mock session', async ({
  page,
}) => {
  let key = ''
  let release = () => {}
  const stalled = new Promise<void>((resolve) => {
    release = resolve
  })
  const calls = await fixtures(page, {
    override(route, call) {
      if (call.path.endsWith('/mock/generate')) {
        key = route.request().headers()['idempotency-key']
        return stalled.then(() => route.abort()).catch(() => {})
      }
      if (key && call.path.endsWith('/job-requests/' + key))
        return route.fulfill({ json: { job_type: 'exam_mock', job_id: 'm1', session_id: 's1' } })
      if (call.path.endsWith('/questions'))
        expect(new URL(route.request().url()).searchParams.get('mock_session_id')).toBe('s1')
      return papers(route, call)
    },
  })
  await page.goto('/courses/vision?view=quiz&mode=mock')
  await page.getByRole('button', { name: /生成模拟卷/ }).click()
  await page.getByRole('button', { name: '确认生成' }).click()
  await expect.poll(() => key).toBeTruthy()
  await expect(page.locator('.job-shelf')).toContainText('正在提交')
  await expect(page.getByText(/试卷生成后会自动打开/)).toHaveCount(0)
  await page.reload()
  release()
  await expect(page.getByText('Which operator detects edges?')).toBeVisible()
  expect(calls.filter((c) => c.path.endsWith('/mock/generate'))).toHaveLength(1)
  expect(calls.filter((c) => c.path.endsWith('/job-requests/' + key)).map((c) => c.method)).toEqual(['GET'])
})

for (const mode of ['draft', 'receipt', 'service outage'] as const) {
  test(
    'open a saved paper after reload and recover ' + mode + ' without silent resubmission',
    async ({ page }) => {
      let key = '',
        checks = 0
      const calls = await fixtures(page, {
        override(route, call) {
          if (call.path.endsWith('/past-exams'))
            return route.fulfill({
              json: [
                {
                  artifact_id: 19,
                  file_name: 'Vision Final',
                  question_count: 2,
                  created_at: '2025-01-01',
                  is_unlocked: true,
                },
              ],
            })
          if (call.path.endsWith('/submit')) {
            key = route.request().headers()['idempotency-key']
            return route.abort()
          }
          if (key && call.path.endsWith('/submissions/' + key)) {
            checks++
            if (mode === 'service outage' && checks === 1) return route.fulfill({ status: 503, json: {} })
            if (checks === 1) return route.fulfill({ json: { status: 'pending' } })
            return route.fulfill({
              json: {
                status: 'done',
                results: [
                  { question_id: 101, is_correct: true, feedback: 'Restored MCQ' },
                  { question_id: 102, is_correct: true, feedback: 'Restored writing' },
                ],
              },
            })
          }
          if (key && call.path === '/credits/balance') return route.fulfill({ json: { balance: 0 } })
          return papers(route, call)
        },
      })
      const open = (label: string) => page.getByRole('button', { name: label, exact: true }).click()
      await page.goto('/courses/vision?view=quiz')
      await open('开始作答')
      await open('标记题目')
      await page.getByText('Sobel', { exact: true }).click()
      await open('下一题')
      await page.getByLabel('你的答案').fill('My private answer')
      await expect(page.getByText(/草稿已暂存/)).toBeVisible()
      if (mode !== 'draft') {
        await page
          .getByRole('button', { name: /交卷批改/ })
          .last()
          .click()
        await open('确认交卷')
        await expect.poll(() => checks).toBeGreaterThan(0)
        expect(key).toMatch(/^[0-9a-f-]{36}$/)
      }
      if (mode === 'service outage') {
        await expect(page.getByText(/无法确认交卷结果/)).toBeVisible()
        await open('再次查询')
      } else {
        await page.reload()
        await open('继续作答')
      }
      if (mode === 'draft') {
        await expect(page.getByLabel('你的答案')).toHaveValue('My private answer')
        await open('上一题')
        await expect(page.getByLabel('标记题目')).toHaveAttribute('aria-pressed', 'true')
        await expect(page.getByRole('button', { name: /Sobel/ })).toHaveAttribute('aria-pressed', 'true')
        await open('重置本次作答')
        await page.getByRole('dialog').getByRole('button', { name: '确认', exact: true }).click()
        await open('返回试卷列表')
        await expect(page.getByRole('button', { name: '开始作答' })).toBeVisible()
      } else {
        await expect(page.getByText('Restored writing')).toBeVisible()
        await expect(page.getByText('Restored MCQ')).toBeVisible()
      }
      expect(calls.filter((c) => c.path.endsWith('/submit'))).toHaveLength(mode === 'draft' ? 0 : 1)
      expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('My private answer')
    },
  )
}

test('check flags and missed questions before grading, retain writing and isolate pending feedback', async ({
  page,
}) => {
  const calls = await fixtures(page, { override: papers })
  await page.goto('/courses/vision?view=quiz')
  const button = (name: string | RegExp) => page.getByRole('button', { name })
  await button(/解锁 · 150/).click()
  await button('确认解锁').click()
  await button('开始作答').click()
  await page.getByLabel('标记题目').click()
  await page.getByText('Sobel', { exact: true }).click()
  await button(/交卷批改/)
    .first()
    .click()
  await button('检查未作答 · 第 2 题').click()
  const essay = page.getByLabel('你的答案')
  await essay.fill('The model memorises noise.')
  await expect(page.getByText('英文 4 词')).toBeVisible()
  await button(/交卷批改/)
    .last()
    .click()
  await button('检查已标记 · 第 1 题').click()
  await expect(page.getByText(first.question_text)).toBeVisible()
  expect(calls.filter((c) => c.path.endsWith('/submit'))).toHaveLength(0)
  await button('下一题').click()
  await expect(essay).toHaveValue('The model memorises noise.')
  await button(/交卷批改/)
    .last()
    .click()
  await button('确认交卷').click()
  await button('只看待复核 · 1').click()
  await expect(page.locator('.question-sheet')).toHaveCount(1)
  await expect(page.getByText(second.question_text)).toBeVisible()
  await expect(page.getByText(first.question_text)).toHaveCount(0)
  await button('显示整卷').click()
  await expect(page.locator('.question-sheet')).toHaveCount(2)
  expect(calls.filter((c) => c.path.endsWith('/submit'))).toHaveLength(1)
})

test('an interrupted mistake save stays actionable after reloading a practice attempt', async ({ page }) => {
  let fail = true
  const reviewPrefetches: string[] = []
  page.on('request', (request) => {
    const { pathname, searchParams } = new URL(request.url())
    if (pathname === '/courses/vision' && searchParams.get('view') === 'notes-and-mistakes')
      reviewPrefetches.push(pathname)
  })
  const calls = await fixtures(page, {
    override(route, call) {
      if (call.path.endsWith('/flashcard-mistakes') && call.method === 'POST' && fail)
        return route.abort('connectionreset')
      return papers(route, call)
    },
  })
  await page.goto('/courses/vision?view=quiz&mode=practice')
  await page.getByRole('button', { name: /Gaussian blur/ }).click()
  const retry = page.getByRole('button', { name: '重试保存', exact: true })
  await expect(retry).toBeVisible()
  await expect(page.locator('.question-body .wrong')).toContainText('Gaussian blur')
  await page.reload()
  await expect(page.locator('.question-body .wrong')).toContainText('Gaussian blur')
  await expect(retry).toBeVisible()
  fail = false
  await retry.click()
  await expect(page.locator('.quiz-score')).toContainText('已加入错题本')
  await page.reload()
  await expect(page.locator('.question-body .wrong')).toContainText('Gaussian blur')
  await expect(retry).toHaveCount(0)
  const saves = calls.filter((c) => c.path.endsWith('/flashcard-mistakes') && c.method === 'POST')
  expect(saves).toHaveLength(2)
  expect(saves[1].body).toMatchObject({ output_id: 1, card_index: 0, card_type: 'practice_mcq' })
  // A reload can abort speculative requests in WebKit. Only open review on explicit navigation.
  expect(reviewPrefetches).toEqual([])
  expect(calls.some((c) => c.path.endsWith('/generate/quiz') || c.path.endsWith('/exam/submit'))).toBe(false)
})
