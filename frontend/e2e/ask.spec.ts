import { pick } from './pick'
import { expect, test, capture, fixtures } from './fixture'
const path = '/courses/vision?view=flashcards'
const answer = '**Sobel 算子**近似计算图像梯度。\n\n$$G=\\sqrt{G_x^2 + G_y^2}$$\n\n梯度越大，边缘越明显。'
const stream = (result: string) => ({
  contentType: 'text/event-stream',
  body: [
    { type: 'status', phase: 'generating' },
    { type: 'token', text: '开始思考' },
    {
      type: 'done',
      answer: result,
      sources: [
        { file_name: 'Lecture 01', storage_url: 'https://files.example.test/reference.pdf', artifact_id: 1 },
      ],
      image_url: null,
    },
  ]
    .map((data) => 'data: ' + JSON.stringify(data) + '\n\n')
    .join(''),
})
test('English feedback shortcuts preserve typed work, wait for explicit send and present both languages', async ({
  page,
}) => {
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path.endsWith('/ask/stream'))
        return route.fulfill(
          stream('【English】\nA median filter rejects outliers.\n\n【中文】\n中值滤波能抑制离群值。'),
        )
    },
  })
  await page.goto(path)
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await btn('AI 问答').click()
  await expect(page.getByLabel('问答课程')).toContainText('Computer Vision')
  await expect(page.getByLabel('问答课程')).toContainText('计算机视觉')
  const field = page.getByLabel('输入问题')
  const original = 'A median filter remove noise.'
  await field.fill(original)
  await btn('改英文试答').click()
  await expect(btn('改英文试答')).toHaveAttribute('aria-pressed', 'true')
  await expect(field).toHaveValue(/概念和英文表达/)
  expect(await field.inputValue()).toContain(original)
  await btn('只看答案').click()
  await expect(field).toHaveValue(/一句话理由/)
  expect(await field.inputValue()).not.toContain('概念和英文表达')
  await btn('只看答案').click()
  await expect(field).toHaveValue(original)
  await btn('改英文试答').click()
  expect(calls.some((c) => c.path.endsWith('/ask/stream'))).toEqual(false)
  await btn('发送').click()
  const reply = page.locator('.ask-reply')
  await expect(reply.locator('[lang="en"].parallel-body')).toHaveText('A median filter rejects outliers.')
  await expect(reply.locator('[lang="zh"].parallel-body')).toHaveText('中值滤波能抑制离群值。')
  await expect(reply).not.toContainText('【English】')
  expect(calls.filter((c) => c.path.endsWith('/ask/stream'))).toHaveLength(1)
  expect(calls.some((c) => c.path.endsWith('/translate'))).toEqual(false)
})
test('AI streams render math, retain per-course context and clear only the chosen course', async ({
  page,
}) => {
  const calls = await fixtures(page, {
    override: (route, { path }) => {
      if (path.endsWith('/ask/stream'))
        return route.fulfill(stream(path.includes('vision') ? answer : 'Second course'))
    },
  })
  await page.goto(path)
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await btn('AI 问答').click()
  await page.getByLabel('输入问题').fill('为什么 Sobel 算子适合检测边缘？')
  await btn('发送').click()
  await expect(page.locator('.ask-reply .katex').first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Lecture 01' })).toHaveAttribute(
    'href',
    'https://files.example.test/reference.pdf',
  )
  await capture(page, 'ask')
  await btn('只看答案').click()
  await expect(page.getByLabel('输入问题')).toHaveValue(/一句话理由/)
  expect(calls.filter((c) => c.path.endsWith('/ask/stream'))).toHaveLength(1)
  await btn('发送').click()
  await expect(page.locator('.ask-reply .katex')).toHaveCount(2)
  expect(
    (calls.filter((c) => c.path.endsWith('/ask/stream'))[1].body as { history: unknown[] }).history,
  ).toHaveLength(2)
  await pick(page.getByLabel('问答课程'), 'ml')
  await expect(page.locator('.ask-reply')).toHaveCount(0)
  await page.getByLabel('输入问题').fill('What is a loss function?')
  await btn('发送').click()
  await expect(page.getByText('Second course')).toBeVisible()
  await btn('清空对话').click()
  await btn('清空').click()
  await pick(page.getByLabel('问答课程'), 'vision')
  await expect(page.locator('.ask-reply .katex')).toHaveCount(2)
  await page.reload()
  await btn('AI 问答').click()
  await expect(page.locator('.ask-reply .katex')).toHaveCount(2)
})
test('a minimized response is delivered, stop ends pending requests, and retry does not auto-bill', async ({
  page,
}) => {
  const calls = await fixtures(page, {
    override: (route, { path }) => {
      if (path.endsWith('/ask/stream'))
        return new Promise<void>((resolve) => setTimeout(resolve, 1100)).then(() =>
          route.fulfill(stream('Received')),
        )
    },
  })
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto(path)
  await btn('AI 问答').click()
  await page.getByLabel('输入问题').fill('First')
  await btn('发送').click()
  await btn('最小化').click()
  await expect(page.locator('.ai-tool b')).toHaveText('1')
  await btn('AI 问答').click()
  await expect(page.getByText('Received')).toBeVisible()
  await page.getByLabel('输入问题').fill('Cancel')
  await btn('发送').click()
  await expect.poll(() => calls.filter((c) => c.path.endsWith('/ask/stream')).length).toBe(2)
  await btn('停止生成').click()
  await expect(page.getByText('已停止接收回答。')).toBeVisible()
  await btn('重新提问').click()
  await expect(page.getByLabel('输入问题')).toHaveValue('Cancel')
  expect(calls.filter((c) => c.path.endsWith('/ask/stream'))).toHaveLength(2)
})
test('image questions use multipart, previews are session-only, guest accounts never generate', async ({
  page,
}) => {
  const walletPages: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname === '/credits') walletPages.push(url.pathname)
  })
  const calls = await fixtures(page, {
    override: (route, { path }) => {
      if (path === '/courses/vision/generate/ask-image') {
        expect(route.request().headers()['content-type']).toContain('multipart/form-data')
        return route.fulfill({ json: { answer: 'Image received', sources: [] } })
      }
    },
  })
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto(path)
  await btn('AI 问答').click()
  await page.locator('.ask-compose input[type=file]').setInputFiles({
    name: 'test.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2O0AAAAASUVORK5CYII=',
      'base64',
    ),
  })
  await btn('发送').click()
  await expect(page.getByText('Image received')).toBeVisible()
  await page.reload()
  await btn('AI 问答').click()
  await expect(page.getByText('图片未保存在本机')).toBeVisible()
  await page.evaluate(() => localStorage.setItem('user_role', 'guest'))
  await page.reload()
  await btn('AI 问答').click()
  await expect(page.getByText('注册后可以提问')).toBeVisible()
  expect(calls.filter((c) => c.path.includes('/generate/ask'))).toHaveLength(1)
  expect(walletPages).toEqual([])
})
test('the tool window follows the mobile viewport or remembers its desktop position', async ({
  page,
  isMobile,
}) => {
  await fixtures(page)
  await page.goto(path)
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await btn('AI 问答').click()
  const win = page.getByRole('dialog', { name: 'AI 问答' })
  if (isMobile) {
    const input = page.getByLabel('输入问题')
    await input.fill('Unsent draft')
    await page.setViewportSize({ width: 390, height: 480 })
    await expect(win).toHaveAttribute('aria-modal', 'true')
    await expect(win.locator('.window-resize')).toHaveCount(0)
    await expect.poll(async () => (await win.boundingBox())!.height).toBe(480)
    await expect(input).toBeInViewport({ ratio: 1 })
    await expect(btn('发送')).toBeInViewport({ ratio: 1 })
    await btn('最小化').click()
    await page.setViewportSize({ width: 390, height: 844 })
    await btn('AI 问答').focus()
    await page.keyboard.press('Enter')
    await expect(input).toHaveValue('Unsent draft')
    await expect.poll(async () => (await win.boundingBox())!.height).toBe(844)
    await page.keyboard.press('Escape')
    await expect(win).toHaveCount(0)
    await expect(btn('AI 问答')).toBeFocused()
    return
  }
  const before = (await win.boundingBox())!
  await page.mouse.move(before.x + 60, before.y + 25)
  await page.mouse.down()
  await page.mouse.move(230, 110, { steps: 8 })
  await page.mouse.up()
  const position = async () => {
    const { x, y } = (await win.boundingBox())!
    return [Math.round(x), Math.round(y)]
  }
  await expect.poll(position).toEqual([170, 85])
  const handle = (await win.locator('.window-resize.both').boundingBox())!
  const start = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 42, start.y + 34, { steps: 3 })
  await page.mouse.up()
  const size = async () => {
    const { width, height } = (await win.boundingBox())!
    return [Math.round(width), Math.round(height)]
  }
  const expectedSize = [Math.round(before.width) + 42, Math.round(before.height) + 34]
  await expect.poll(size).toEqual(expectedSize)
  await btn('关闭').click()
  await btn('AI 问答').click()
  await expect.poll(position).toEqual([170, 85])
  await expect.poll(size).toEqual(expectedSize)
  await btn('放大').click()
  await expect(btn('还原')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(win).toHaveCount(0)
})

test('private references survive a reload without keeping the signed address or charging again', async ({
  page,
}) => {
  const stored = 'https://files.example.test/storage/v1/object/sign/artifacts/old.pdf?token=old-value'
  const endpoint = '/courses/vision/artifacts/1/link'
  let temporaryFailure = true
  const calls = await fixtures(page, {
    override: (route, { path }) => {
      if (path.endsWith('/ask/stream')) {
        const data = stream(answer)
        data.body = data.body.replace('https://files.example.test/reference.pdf', stored)
        return route.fulfill(data)
      }
      if (path === endpoint) {
        if (temporaryFailure) {
          temporaryFailure = false
          return route.fulfill({ status: 503, json: { detail: 'Temporarily unavailable' } })
        }
        const origin = new URL(route.request().url()).origin
        return route.fulfill({
          json: {
            file_name: 'Reference.pdf',
            storage_url: origin + '/storage/v1/object/sign/artifacts/new.pdf?token=new-value',
            expires_in: 3600,
          },
        })
      }
    },
  })
  await page.route('**/storage/v1/object/sign/artifacts/new.pdf*', (route) =>
    route.fulfill({ contentType: 'text/plain', body: 'Local material open' }),
  )
  const ask = page.getByRole('button', { name: 'AI 问答', exact: true })
  await page.goto(path)
  await ask.click()
  await page.getByLabel('输入问题').fill('Lecture 01')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  const citation = page.getByRole('link', { name: 'Lecture 01' })
  await expect(citation).toHaveAttribute('href', '/files/vision/1')
  await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).toContain('Lecture 01')
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('old-value')
  await page.reload()
  await ask.click()
  await expect(citation).toHaveAttribute('href', '/files/vision/1')
  await page.goto('/files/vision/1')
  await expect(page.getByText('暂时无法打开资料')).toBeVisible()
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await expect(page.getByText('Local material open')).toBeVisible()
  expect(calls.filter((c) => c.path === endpoint).map((c) => c.method)).toEqual(['GET', 'GET'])
  expect(calls.filter((c) => c.path.includes('/unlock'))).toHaveLength(0)
})

test('flashcard review previews the right prompt, shields unsent questions and files, and waits to send', async ({
  page,
}) => {
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path.endsWith('/ask/stream'))
        return route.fulfill(stream('【English】\nSobel detects edges.\n\n【中文】\n索贝尔算子检测边缘。'))
    },
  })
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  const field = page.getByLabel('输入问题')
  const sentence = 'Sobel find image gradients.'
  const vision = 'Keep this unsent image here.'
  const ml = 'Other course work in progress'
  await page.goto(path)
  await btn('AI 问答').click()
  await field.fill(vision)
  await page.locator('.ask-compose input[type=file]').setInputFiles({
    name: 'test.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2O0AAAAASUVORK5CYII=',
      'base64',
    ),
  })

  await expect(page.locator('.ask-file')).toContainText('test.png')
  await pick(page.getByLabel('问答课程'), 'ml')
  await expect(field).toHaveValue('')
  await expect(page.locator('.ask-file')).toHaveCount(0)
  await field.fill(ml)
  await btn('最小化').click()
  await btn('英文试答').click()
  await page.getByLabel('英文试答').fill(sentence)
  await btn('查看答案').click()
  await btn('转到 AI 润色').click()
  const staged = page.getByLabel('我的英文试答')
  await expect(page.locator('.review-scope')).toContainText('Computer Vision')
  await expect(page.locator('.review-prompt')).toContainText('What does a Sobel filter detect?')
  await expect(staged).toHaveValue(sentence)
  await expect(page.getByRole('dialog', { name: '润色英文试答' })).not.toContainText('Edges')
  await expect(btn('发送 · 20 积分')).toBeEnabled()
  await staged.fill(' ')
  await expect(btn('发送 · 20 积分')).toBeDisabled()
  await expect(page.locator('.ask-file')).toHaveCount(0)
  await btn('回到原草稿').click()
  await expect(field).toHaveValue(vision)
  await expect(page.locator('.ask-file')).toContainText('test.png')
  await btn('最小化').click()
  await btn('转到 AI 润色').click()
  await expect(page.locator('.ask-file')).toHaveCount(0)
  const edited = (await staged.inputValue()).replace('Sobel find', 'Sobel finds')
  await staged.fill(edited)
  await btn('最小化').click()
  await btn('AI 问答').click()
  await expect(staged).toHaveValue(edited)
  expect(JSON.stringify(calls)).not.toContain('Sobel find')
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
    'Sobel find',
  )
  await btn('发送 · 20 积分').click()
  await expect(page.locator('.ask-reply .parallel-zh')).toContainText('索贝尔算子检测边缘')
  const asked = calls.filter((c) => c.path.includes('/generate/ask'))
  expect(asked).toHaveLength(1)
  expect(asked[0].path).toContain('/vision/generate/ask/stream')
  expect(asked[0].body).toMatchObject({
    question: expect.stringContaining(edited),
    context_mode: 'all',
    history: [],
  })
  expect(JSON.stringify(asked)).toContain('What does a Sobel filter detect?')
  expect(JSON.stringify(asked)).toContain('检查概念和英文表达')
  expect(JSON.stringify(asked)).not.toContain('Edges')
  expect(JSON.stringify(asked)).not.toContain(vision)
  expect(JSON.stringify(asked)).not.toContain(ml)
  await expect(field).toHaveValue(vision)
  await expect(page.locator('.ask-file')).toContainText('test.png')
  await pick(page.getByLabel('问答课程'), 'ml')
  await expect(field).toHaveValue(ml)
  await expect(page.locator('.ask-file')).toHaveCount(0)
  await btn('最小化').click()
  await expect(page.locator('.draft-compare p')).toHaveText(sentence)
})

test('a guest can write and compare without prompting for a purchase or sending their draft', async ({
  page,
}) => {
  const calls = await fixtures(page, { guest: true })
  await page.goto(path)
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await btn('英文试答').click()
  const text = 'Guest observation stays in this tab.'
  await page.getByLabel('英文试答').fill(text)
  await btn('查看答案').click()
  await expect(page.locator('.draft-compare p')).toHaveText(text)
  await expect(btn('转到 AI 润色')).toHaveCount(0)
  await expect(page.locator('.term-back .parallel-zh')).toBeVisible()
  await expect(page.locator('.term-back .parallel-en')).toBeVisible()
  expect(JSON.stringify(calls)).not.toContain(text)
})
test('English review respects low balance, Escape and a narrow soft keyboard', async ({ page, isMobile }) => {
  const calls = await fixtures(page, {
    override(route, { path }) {
      if (path === '/credits/balance') return route.fulfill({ json: { balance: 19 } })
    },
  })
  await page.addInitScript(() => localStorage.setItem('ui_lang', 'en'))
  if (isMobile) await page.setViewportSize({ width: 320, height: 710 })
  await page.goto(path)
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await btn('Write in English').click()
  const text = 'A gradient points uphill.'
  await page.getByLabel('Your English answer').fill(text)
  await btn('Show answer').click()
  const forward = btn('Review with AI')
  await expect(forward).toBeVisible()
  const bounds = await forward.boundingBox()
  expect(bounds!.height).toBeLessThan(52)
  expect(bounds!.width).toBeGreaterThan(75)
  await forward.click()
  const box = page.getByLabel('My answer', { exact: true })
  await expect(box).toHaveValue(text)
  await expect(page.locator('.front-plane')).toHaveJSProperty('inert', true)
  await expect(page.getByRole('dialog', { name: 'Review my English' }).getByText('4 words')).toBeVisible()
  await expect(btn('Send · 20 credits')).toHaveCount(0)
  if (isMobile) await page.setViewportSize({ width: 320, height: 440 })
  await box.focus()
  await box.press('Enter')
  const panel = page.getByRole('dialog', { name: 'Review my English' })
  if (isMobile) await expect(page.locator('.study-shell')).toHaveJSProperty('inert', true)
  await expect(panel.getByRole('link', { name: 'Buy credits' })).toBeInViewport()
  expect(await page.locator('.review-sheet').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(
    2,
  )
  await page.keyboard.press('Escape')
  await expect(page.locator('.review-sheet')).toHaveCount(0)
  await expect(page.locator('.draft-compare p')).toHaveText(text)
  expect(JSON.stringify(calls)).not.toContain(text)
})
