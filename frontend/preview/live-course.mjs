/** Authenticated journey against the disposable real-course rehearsal in checks.live_course. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium, expect } from '@playwright/test'

const input = JSON.parse(readFileSync(0, 'utf8'))
const base = 'http://127.0.0.1:3210'
const storage = new URL(input.storage)
assert.equal(storage.hostname, '127.0.0.1')
assert.equal(storage.protocol, 'http:')
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_BIN || undefined,
  args: ['--no-proxy-server', '--disable-dev-shm-usage'],
})
const context = await browser.newContext({
  baseURL: base,
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
  viewport: { width: 1330, height: 930 },
  serviceWorkers: 'block',
})
const page = await context.newPage()
page.setDefaultTimeout(18000)
const errors = []
let course = ''
let step = 'startup'
let started = Date.now()
function milestone(next) {
  console.log('BROWSER', course, step, 'ok', Math.round((Date.now() - started) / 100) / 10, 's')
  step = next
  started = Date.now()
}
const button = (name, scope = page) => scope.getByRole('button', { name, exact: typeof name === 'string' })
const timeout = { timeout: 90000 }
const assertBoth = async (scope) => {
  await expect(
    scope.locator('.parallel-answer:not(.concise) .parallel-en .parallel-body').first(),
  ).toContainText(/[A-Za-z]{2,}/, timeout)
  await expect(
    scope.locator('.parallel-answer:not(.concise) .parallel-zh .parallel-body').first(),
  ).toContainText(/[\u3400-\u9fff]/, timeout)
}
const fits = async () => {
  const width = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert.ok(width <= 2, 'horizontal page overflow')
}
page.on('pageerror', (error) => errors.push(error.name))
page.on('response', (r) => {
  if (r.status() >= 400)
    errors.push(
      'HTTP-' +
        r.status() +
        '-' +
        new URL(r.url()).pathname
          .split('/')
          .slice(-2)[0]
          .replace(/[^a-z-]/g, '')
          .slice(0, 24),
    )
})
await page.context().route('**/*', (route) => {
  const url = new URL(route.request().url())
  if (
    url.origin === base ||
    (url.origin === storage.origin && url.pathname.startsWith('/storage/v1/object/sign/local-artifacts/'))
  )
    return route.continue()
  errors.push('external')
  return route.abort()
})
try {
  const match = await page.request.get('/gateway/_local_release_check', { maxRedirects: 0 })
  assert.ok(input.marker && match.ok() && (await match.json()).id === input.marker)
  await page.addInitScript(() => localStorage.setItem('ui_lang', 'zh'))
  await page.goto('/login')
  await page.getByLabel('邮箱').fill(input.email)
  await page.locator('#password').fill(input.password)
  await button('登录').click()
  await expect(page.getByRole('heading', { name: '我的课程' })).toBeVisible(timeout)
  milestone('dashboard')
  for (const [index, c] of input.courses.entries()) {
    course = c.code
    if (index) await page.goto('/dashboard')
    await expect(page.getByRole('main')).toContainText(c.code)
    if (input.courses.length === 2) {
      await button('全部 2 场').click()
      await expect(page.locator('.exam-agenda .exam-entry')).toHaveCount(2)
      await expect(page.locator('.exam-agenda')).toContainText('悉尼')
      await button('关闭', page.locator('.exam-agenda')).click()
    }
    await fits()
    milestone('library')
    await page.locator('.library-shortcut').click()
    const search = page.locator('.hub').getByRole('searchbox')
    await search.fill(c.code.replace('COMP', 'COMP '))
    const row = page.locator('.file-row').filter({ hasText: c.file })
    await expect(row).toHaveCount(1)
    await button('预览', row).click()
    milestone('PDF')
    const canvas = page.locator('.pdf-sheet canvas')
    await expect(canvas).toBeVisible(timeout)
    const pagenum = page.getByLabel('讲义页码', { exact: true })
    const n = c.code === 'COMP9517' ? '16' : '20'
    await pagenum.fill(n)
    await pagenum.press('Enter')
    await expect(pagenum).toHaveValue(n)
    await expect(canvas).toBeVisible(timeout)
    await expect(page.locator('.pdf-text')).toContainText(/[a-zA-Z]{3,}/, timeout)
    await fits()
    milestone('ask')
    await button('问这份资料').click()
    const tutor = page.locator('.ask-window')
    await tutor
      .getByRole('textbox')
      .fill(
        c.code === 'COMP9517'
          ? 'For a real 2D image, what does Fourier conjugate symmetry imply for the magnitude? Give one exam sentence.'
          : 'Explain one rule from this lecture and show one numerical example. 用一句英文和一句中文回答。',
      )
    await button('发送', tutor).click()
    await expect(tutor.locator('.ask-sources a')).toHaveText(c.file, timeout)
    await assertBoth(tutor)
    await fits()
    milestone('source selection')
    await button('用它出题', tutor).click()
    const modal = page.locator('dialog[open]')
    await expect(modal).toContainText(c.file)
    if (input.generate) {
      await button('确认生成', modal).click()
      await expect(page).toHaveURL(/mode=practice/)
      await expect(page.locator('.practice-set article').first()).toBeVisible({ timeout: 780000 })
      milestone('quiz')
    } else {
      await button('取消', modal).click()
      if (c.quiz) await page.goto('/courses/' + c.id + '?view=quiz&mode=practice')
      milestone('quiz')
    }
    if (c.quiz || input.generate) {
      const articles = page.locator('.practice-set article')
      await expect(articles.first()).toBeVisible()
      const count = await articles.count()
      assert.ok(count >= 3)
      const missed = []
      for (let i = 0; i < count; i++) {
        const question = articles.nth(i)
        await question.locator('.choices button').first().click()
        step = 'quiz-' + (i + 1)
        await assertBoth(question.locator('.notice'))
        const key = await question.locator('.choices button.correct b').textContent()
        if (key !== 'A') missed.push([i, key])
      }
      assert.ok(missed.length > 0)
      await expect(articles.first().getByRole('link').filter({ hasText: c.file })).toBeVisible()
      step = 'cite PDF'
      const exact = page.locator('.practice-set a[href*="?page="]')
      if (await exact.count()) {
        const href = await exact.first().getAttribute('href')
        const pageNumber = new URL(href, base).searchParams.get('page')
        const viewer = await context.newPage()
        const opened = viewer.waitForRequest((r) => new URL(r.url()).origin === storage.origin, timeout)
        await viewer.goto(new URL(href, base).href, { waitUntil: 'commit' })
        const file = await opened
        assert.ok(new URL(file.url()).pathname.endsWith('/' + c.id + '.pdf'))
        assert.ok(Number(pageNumber) > 0)
        await viewer.close()
      }
      await fits()
      step = 'resume practice'
      await page.reload()
      await expect(page.locator('.practice-set .choices .wrong')).toHaveCount(missed.length)
      milestone('retry')
      await button('只练错题').click()
      await expect(articles).toHaveCount(missed.length)
      for (const [i, key] of missed) {
        const node = page.locator('#practice-question-' + i)
        await node
          .locator('.choices button')
          .nth(key.charCodeAt(0) - 65)
          .click()
        await expect(node.locator('.choices .wrong')).toHaveCount(0)
      }
      await expect(page.locator('.round-actions')).toContainText('这一轮全对')
      await expect(page.locator('.round-actions')).not.toContainText('正在同步')
    }
    milestone('flashcards')
    if (c.cards) {
      await page.goto('/courses/' + c.id + '?view=flashcards')
      const deck = page.locator('.deck-paper')
      await expect(deck).toBeVisible()
      let tried = false
      for (let j = 0; j < c.cards; j++) {
        if (await button('查看答案').isVisible()) {
          await button('英文试答').click()
          await page
            .locator('.answer-draft textarea')
            .fill('I need to state the assumptions before applying this rule.')
          await button('查看答案').click()
          await expect(page.locator('.draft-compare')).toContainText('assumptions')
          await assertBoth(page.locator('.deck-answer'))
          await fits()
          await button('没记住').click()
          tried = true
          break
        }
        await button('跳过').click()
      }
      assert.ok(tried)
    }
    milestone('mock exam')
    if (c.paper) {
      await page.goto('/courses/' + c.id + '?view=quiz&mode=mock')
      await button('开始作答').first().click()
      const first = page.locator('.question-sheet').first()
      const choice = first.locator('.choices button').nth(c.wrong)
      await choice.click()
      await button('标记题目').first().click()
      await page.reload()
      await button('继续作答').first().click()
      await expect(choice).toHaveAttribute('aria-pressed', 'true')
      await expect(button('标记题目').first()).toHaveAttribute('aria-pressed', 'true')
      await button(/^交卷批改/)
        .last()
        .click()
      await button('确认交卷').click()
      await button('只看答错 · 1').click(timeout)
      await expect(page.locator('.question-sheet')).toHaveCount(1)
      await assertBoth(first)
      await fits()
      milestone('mock review')
      await page.locator('.review-jumps a[href*="view=notes-and-mistakes"]').click()
      await button(/^模拟题\s*\d+$/, page.locator('.mistake-sources')).click()
      await button('重练错题').click()
      const round = page.locator('.retry-sheet')
      await round.locator('.choices button').nth(c.correct).click()
      await expect(round).toContainText('已掌握')
      await button('完成', round).click()
      milestone('back to plan')
      if (c.cards) await expect(button(/再练其他/, round)).toBeVisible()
      await round.locator('a[href*="view=planner"]').click()
    } else {
      await page.goto('/courses/' + c.id + '?view=planner')
    }
    milestone('revision plan')
    const shortcuts = page.locator('.plan-shortcuts')
    await expect(shortcuts).toBeVisible()
    if (c.cards) await expect(shortcuts).toContainText('重练 1 道错题')
    await page.setViewportSize({ width: 390, height: 844 })
    await fits()
    await page.setViewportSize({ width: 1330, height: 930 })
    milestone('dashboard')
  }
  await page.goto('/credits')
  await expect(button('刷新明细')).toBeVisible()
  assert.deepEqual(errors, [])
  console.log('BROWSER PASS', input.courses.length, 'courses')
} catch (e) {
  console.error(
    'BROWSER_STOP',
    course,
    step,
    e.name,
    errors.join(',').slice(0, 180),
    String(e.stack).match(/live-course\.mjs:\d+:\d+/)?.[0],
  )
  process.exitCode = 1
} finally {
  await browser.close()
}
