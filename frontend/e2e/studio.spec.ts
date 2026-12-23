import { test, expect, fixtures, capture } from './fixture'
const id = 'b506ff0a-e695-4453-b7dc-4465942f5bd9'
const url = '/classroom/' + id
const endpoint = '/api/classroom/' + id + '/classroom'
const lesson = {
  id,
  stage: { id, name: '边缘检测与图像梯度' },
  scenes: [
    {
      id: 'intro',
      stageId: id,
      order: 1,
      title: '从亮度变化识别边缘',
      type: 'slide',
      actions: [{ type: 'speech', text: '先观察每一列的变化，再比较相邻像素。' }],
      content: {
        type: 'slide',
        canvas: {
          elements: [
            {
              type: 'text',
              left: 10,
              top: 10,
              content:
                '<p>图像梯度表示<strong>亮度变化</strong>的方向和大小。</p><script>window.fakeScript=true</script>',
            },
            { type: 'latex', left: 10, top: 40, latex: 'G = \\sqrt{G_x^2 + G_y^2}' },
            {
              type: 'table',
              left: 10,
              top: 80,
              data: [
                [{ text: '位置' }, { text: '左侧' }, { text: '中间' }, { text: '右侧' }],
                [{ text: '亮度' }, { text: '30' }, { text: '128' }, { text: '220' }],
              ],
            },
          ],
        },
      },
    },
    {
      id: 'exercise',
      stageId: id,
      order: 2,
      title: '辨别算子',
      type: 'quiz',
      content: {
        type: 'quiz',
        questions: [
          {
            id: 'a',
            type: 'multiple',
            question: '哪些能检测边缘？',
            options: [
              { value: 'A', label: 'Sobel' },
              { value: 'B', label: 'Prewitt' },
              { value: 'C', label: '中值滤波' },
            ],
            answer: ['A', 'B'],
            analysis: '两者都计算局部梯度。',
          },
          {
            id: 'b',
            type: 'short_answer',
            question: '梯度越大说明什么？',
            analysis: '说明相邻区域的亮度变化更明显。',
          },
        ],
      },
    },
    {
      id: 'try',
      stageId: id,
      order: 3,
      type: 'interactive',
      title: '尝试',
      content: { type: 'interactive', html: '<button onclick="this.textContent=224">Increase</button>' },
    },
  ],
}
test('a standalone lesson link loads a readable slide, mixed quiz, sandbox and whiteboard', async ({
  page,
}) => {
  const translate = '/studio/jobs/' + id + '/translate'
  const terms: Record<string, string> = {
    Sobel: '索贝尔算子',
    Prewitt: '普雷维特算子',
    '两者都计算局部梯度。': 'Both estimate the local gradient.',
    '说明相邻区域的亮度变化更明显。': 'Adjacent regions show a stronger change in intensity.',
  }
  const calls = await fixtures(page, {
    override: (route, { path, body }) => {
      if (path === translate) {
        const { texts } = body as { texts: string[] }
        return route.fulfill({ json: { translations: texts.map((t) => terms[t]) } })
      }
      if (path === endpoint) return route.fulfill({ json: { success: true, classroom: lesson } })
    },
  })
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto(url)
  await expect(page.getByRole('heading', { name: '边缘检测与图像梯度' })).toBeVisible()
  await expect(page.locator('.lesson-scene .katex').first()).toBeVisible()
  await expect(page.getByRole('table')).toContainText('亮度')
  await expect(page.locator('.lesson-scene script')).toHaveCount(0)
  await expect(page.getByText(/先观察每一列/)).toBeVisible()
  await capture(page, 'studio')
  await btn('白板').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await btn('下一节').click()
  await page.getByText('Prewitt', { exact: true }).click()
  await page.getByText('Sobel', { exact: true }).click()
  await page.getByRole('textbox', { name: '第 2 题作答' }).fill('表明亮度变化剧烈')
  expect(calls.filter((c) => c.method !== 'GET')).toEqual([])
  await btn('核对答案').click()
  await expect(page.getByText('答对 1 / 1')).toBeVisible()
  for (const term of Object.values(terms)) await expect(page.getByText(term, { exact: true })).toBeVisible()
  await expect(page.getByText('说明相邻区域的亮度变化更明显。')).toBeVisible()
  await btn('下一节').click()
  const frame = page.locator('.lesson-interactive')
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
  await frame.contentFrame().getByRole('button').click()
  await expect(frame.contentFrame().getByRole('button')).toHaveText('224')
  await btn('上一节').click()
  await expect(page.getByRole('textbox', { name: '第 2 题作答' })).toHaveValue('表明亮度变化剧烈')
  await btn('下一节').click()
  await btn('完成课堂').click()
  await expect(page).toHaveURL(/dashboard/)
  const requests = calls.filter((c) => c.method !== 'GET')
  expect(requests.map((c) => [c.method, c.path])).toEqual([
    ['POST', translate],
    ['POST', translate],
  ])
  const translated = requests.flatMap((c) => (c.body as { texts: string[] }).texts)
  expect(translated.sort()).toEqual(Object.keys(terms).sort())
  expect(translated).not.toContain('表明亮度变化剧烈')
})
test('private lesson errors are recoverable and invalid ownership cannot display a class', async ({
  page,
}) => {
  let attempt = 0
  await fixtures(page, {
    override: (route, { path }) => {
      if (path === endpoint) {
        attempt++
        if (attempt === 1) return route.fulfill({ status: 404, json: { error: 'Classroom not found' } })
        return route.fulfill({ json: { classroom: attempt === 2 ? { ...lesson, id: 'wrong' } : lesson } })
      }
    },
  })
  await page.goto(url)
  await expect(page.getByText('暂时无法打开这堂课')).toBeVisible()
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(page.getByText('Incomplete classroom')).toBeVisible()
  await expect(page.getByText('边缘检测与图像梯度')).toHaveCount(0)
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(page.getByText('边缘检测与图像梯度')).toBeVisible()
})

test('bilingual slides use only displayed text and leave later questions, HTML and formulas out', async ({
  page,
}) => {
  const translate = '/studio/jobs/' + id + '/translate'
  const terms: Record<string, string> = {
    边缘检测与图像梯度: 'Edge detection and image gradients',
    从亮度变化识别边缘: 'Identify edges from intensity changes',
    '图像梯度表示亮度变化的方向和大小。':
      'The gradient gives the direction and magnitude of intensity change.',
    '先观察每一列的变化，再比较相邻像素。': 'Inspect each column before comparing neighbouring pixels.',
  }
  const calls = await fixtures(page, {
    override(route, { path, body }) {
      if (path === endpoint) return route.fulfill({ json: { success: true, classroom: lesson } })
      if (path === translate)
        return route.fulfill({
          json: { translations: (body as { texts: string[] }).texts.map((t) => terms[t]) },
        })
    },
  })
  await page.goto(url)
  const toggle = page.getByRole('button', { name: '中英对照' })
  await expect(page.locator('.lesson-scene strong')).toContainText('亮度变化')
  expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0)
  await toggle.click()
  for (const [selector, text] of [
    ['.page-head h1', Object.values(terms)[0]],
    ['.lesson-scene h2', Object.values(terms)[1]],
    ['.slide-reading', Object.values(terms)[2]],
    ['.lesson-note', Object.values(terms)[3]],
  ]) {
    const part = page.locator(selector).first()
    await part.scrollIntoViewIfNeeded()
    await expect(part).toContainText(text)
  }
  const requests = calls.filter((c) => c.method !== 'GET')
  expect(requests.every((c) => c.path === translate)).toEqual(true)
  expect(requests.flatMap((c) => (c.body as { texts: string[] }).texts).sort()).toEqual(
    Object.keys(terms).sort(),
  )
  await toggle.click()
  await expect(page.locator('.reading-line')).toHaveCount(0)
  await expect(page.locator('.lesson-scene .katex')).toHaveCount(1)
})
