/** Whole-student test. Runs only against a fresh, local, synthetic Exam Master server. */
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { chromium, webkit, expect } from '@playwright/test'
import sharp from 'sharp'

const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const evidence = process.argv.includes('--evidence')
const target = new URL('../../.work/journey/', import.meta.url)
const profiles = [
  {
    id: 'desktop',
    width: 1440,
    height: 960,
    theme: 'light',
    engine: chromium,
    lang: 'zh',
    zone: 'Asia/Shanghai',
  },
  {
    id: 'phone',
    width: 390,
    height: 844,
    theme: 'dark',
    engine: webkit,
    lang: 'zh',
    zone: 'America/Los_Angeles',
  },
  {
    id: 'small',
    width: 320,
    height: 710,
    theme: 'light',
    engine: chromium,
    lang: 'en',
    zone: 'Australia/Sydney',
  },
  {
    id: 'tablet',
    width: 820,
    height: 1024,
    theme: 'dark',
    engine: webkit,
    lang: 'en',
    zone: 'America/New_York',
  },
]

async function visit(origin, { id, width, height, theme, engine, lang, zone }) {
  const fresh = await fetch(origin + '/__preview/reset', { method: 'POST' })
  if (!fresh.ok) throw Error('Test server reset failed')
  const browser = await engine.launch()
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme: theme,
    isMobile: width < 500,
    hasTouch: width <= 820,
    locale: lang === 'zh' ? 'zh-CN' : 'en-AU',
    timezoneId: zone,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  const text = (zh, en) => (lang === 'zh' ? zh : en)
  const byName = (name, scope = page) => scope.getByRole('button', { name, exact: typeof name === 'string' })
  const btn = (zh, en, scope) => byName(text(zh, en), scope)
  const courseNav = async (view, course = 'vision') => {
    const open = btn('打开菜单', 'Open menu')
    if (await open.isVisible()) await open.click()
    await page.locator('.nav-body:visible a[href="/courses/' + course + '?view=' + view + '"]').click()
  }
  const events = []
  let labFetches = 0
  const issues = []
  const report = (problem) => issues.push({ step, problem })
  let step = 'dashboard'
  page.on('crash', () => report('Page crashed'))
  page.on('pageerror', (err) => report(err.message))
  page.on('response', (res) => {
    if (res.status() >= 400) report([res.status(), new URL(res.url()).pathname])
  })
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path === '/__preview/material/vision/2') labFetches++
    if (path.startsWith('/gateway/') && req.method() !== 'GET') events.push(path.slice(8))
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === origin || ['blob:', 'data:'].includes(url.protocol)) return route.continue()
    report('External request blocked')
    return route.abort()
  })
  await page.addInitScript((lang) => {
    localStorage.setItem('access_token', 'preview-student')
    localStorage.setItem('refresh_token', 'preview-student')
    localStorage.setItem('ui_lang', lang)
  }, lang)
  let stages = 0
  const checkpoint = async (name) => {
    step = name
    await page.locator('.loading-state').first().waitFor({ state: 'hidden' })
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ path: axe })
    const errors = await page.evaluate(async () => {
      const overflow = Math.max(
        document.documentElement.scrollWidth - innerWidth,
        ...Array.from(
          document.querySelectorAll(
            'main,dialog[open],.study-window,.question-sheet,.review-notes,.plan-task-row,.round-actions,.practice-set,.deck-finish,.study-deck,.mistake-sources,.exam-entry,.exam-dates,.reading-notes,.reading-space,.reading-notes .note-pages,.file-tools,.ask-sources,.paper-score,.paper-score button,.quiz-score,.plan-resume,.ask-options,.file-row,.hub .shelf',
          ),
        ).map((el) => el.scrollWidth - el.clientWidth),
      )
      const run = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
      })
      const findings = run.violations.map((v) => ({
        rule: v.id,
        example: v.nodes[0].target,
        details: v.nodes[0].failureSummary,
      }))
      if (overflow > 1) findings.push({ overflow })
      return findings
    })
    if (errors.length) report(errors)
    stages++
    if (evidence) {
      const image = await page.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css' })
      await sharp(image)
        .webp({ quality: 92 })
        .toFile(fileURLToPath(new URL(name + '-' + id + '.webp', target)))
    }
  }
  const balance = async () =>
    (
      await (
        await fetch(origin + '/gateway/credits/balance', {
          headers: { Authorization: 'Bearer preview-student' },
        })
      ).json()
    ).balance
  try {
    const start = await balance()
    expect(start).toBe(2780)
    await page.goto(origin + '/dashboard')
    await page.locator('.today-choices a[href*="mode=review"]').waitFor()
    await checkpoint('01-home')
    await btn('全部 2 场', 'All 2 exams').click()
    const dates = page.locator('.exam-agenda')
    const entries = dates.locator('.exam-entry')
    await expect(entries).toHaveCount(2)
    await expect(entries.first()).toContainText('COMP9517')
    await expect(entries.last()).toContainText('COMP9417')
    await expect(entries.first()).toContainText(text('悉尼 09:00', 'Sydney 09:00'))
    if (zone === 'Australia/Sydney') {
      await expect(entries.first()).not.toContainText('Local')
    } else {
      // The Sydney offset changes between test dates. Compute the device reading from the actual instant.
      const examDate = new Date(await entries.first().locator('time').getAttribute('datetime'))
      const clock = new Intl.DateTimeFormat('en-AU', {
        timeZone: zone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(examDate)
      await expect(entries.first().locator('time .muted')).toContainText(clock)
      if (zone.startsWith('America/')) {
        const date = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-AU', {
          timeZone: zone,
          month: 'short',
          day: 'numeric',
        }).format(examDate)
        await expect(entries.first().locator('time .muted')).toContainText(date)
      }
    }
    await checkpoint('01b-exams')
    await btn('关闭', 'Close', dates).click()
    await page.locator('.library-shortcut').click()
    const search = page.locator('.hub').getByRole('searchbox')
    await search.fill('COMP 9517 Week 1')
    const files = page.locator('.file-row')
    await expect(files).toHaveCount(1)
    await expect(files).toContainText('01 ·')
    await search.fill('COMP 9517 Week 2')
    await expect(files).toHaveCount(1)
    await expect(files).toContainText('02 · Sobel Lab.pdf')
    await expect(btn('预览', 'Preview')).toBeInViewport({ ratio: 1 })
    await checkpoint('02-library')
    await page.locator('.hub-section h2 a').first().click()
    await expect(page).toHaveURL(/week=2/)
    await expect(files).toHaveCount(1)
    await page.goBack()
    await expect(search).toHaveValue('COMP 9517 Week 2')
    await page.locator('.hub-section h2 a').first().click()
    await page.locator('.study-return[href="/library"]').click()
    await expect(search).toHaveValue('COMP 9517 Week 2')
    await expect(files).toHaveCount(1)
    await btn('预览', 'Preview').click()
    step = 'read a real two-page PDF'
    const lab = page.locator('.pdf-text')
    const sheet = page.locator('.pdf-sheet canvas')
    const pageNumber = page.getByLabel(text('讲义页码', 'PDF page number'), { exact: true })
    await expect(lab).toContainText('The Sobel operator')
    await expect(lab).toContainText('一阶偏导数')
    await btn('下一页讲义', 'Next PDF page').click()
    await expect(lab).toContainText('perpendicular to the local edge')
    await expect(lab).toContainText('垂直于局部边缘')
    await expect(pageNumber).toHaveValue('2')
    // A visible toolbar and extractable words alone cannot prove that the diagram painted.
    expect(
      await sheet.evaluate((canvas) => {
        const [r, g, b] = canvas
          .getContext('2d')
          .getImageData(Math.floor(canvas.width * 0.23), Math.floor(canvas.height * 0.32), 1, 1).data
        return g > r && g > b
      }),
    ).toBe(true)
    const baseWidth = await sheet.evaluate((c) => c.width)
    await btn('放大讲义', 'Zoom in').click()
    await expect.poll(() => sheet.evaluate((c) => c.width)).toBeGreaterThan(baseWidth)
    await page.locator('.pdf-zoom').click()
    await expect.poll(() => sheet.evaluate((c) => c.width)).toEqual(baseWidth)
    await checkpoint('03-lab')
    await btn('记笔记', 'Take notes').click()
    const editor = page.locator('.reading-notes .bn-editor[contenteditable=true]')
    await editor.waitFor({ timeout: 30000 })
    await expect(page.locator('.reading-notes .scoped-course')).toContainText('COMP9517')
    await editor.click()
    await page.keyboard.insertText('Sobel · Week 2')
    await page.keyboard.press('Enter')
    await page.keyboard.insertText(
      'The image gradient points across the edge, in the direction of the steepest increase in intensity.',
    )
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('梯度指向亮度上升最快的方向，和边缘垂直。')
    if (width <= 880) {
      await btn('阅读资料', 'Read file').click()
      await expect(sheet).toBeVisible()
      await expect(pageNumber).toHaveValue('2')
      await btn('课程笔记', 'Course notes').click()
    }
    await expect(editor).toContainText('和边缘垂直')
    await expect(page.locator('.reading-notes .note-state.saved')).toBeVisible()
    await checkpoint('03b-notes')
    await btn('收起笔记', 'Close notes').click()
    await expect(btn('记笔记', 'Take notes')).toBeFocused()
    await expect(lab).toContainText('Gradient direction')
    expect(labFetches).toBe(1)
    await btn('关闭', 'Close', page.getByRole('dialog')).click()
    await btn('预览', 'Preview').click()
    await expect(lab).toContainText('Gradient direction')
    await expect(pageNumber).toHaveValue('2')
    expect(labFetches).toBe(2)
    await btn('问这份资料', 'Ask about this file').click()
    const tutor = page.locator('.ask-window')
    const prompt = 'In the Sobel lab, why is the gradient perpendicular to the edge? 请给一句考试能写的英文。'
    await tutor.getByRole('textbox').fill(prompt)
    await btn('发送', 'Send', tutor).click()
    await expect(tutor.locator('.ask-sources a')).toHaveCount(1)
    await expect(tutor.locator('.ask-sources a')).toHaveText('02 · Sobel Lab.pdf')
    await expect(tutor).toContainText('steepest increase')
    await expect(tutor).toContainText('沿着边缘走')
    await checkpoint('04-tutor')
    const fromAnswer = btn('用它出题', 'Make a set', tutor)
    const confirm = page.locator('dialog[open]')
    await fromAnswer.click()
    await expect(confirm).toContainText('02 · Sobel Lab.pdf')
    await btn('取消', 'Cancel', confirm).click()
    await expect(tutor).toContainText('steepest increase')
    expect(await balance()).toBe(start - 20)
    await fromAnswer.click()
    await expect(confirm).toContainText('02 · Sobel Lab.pdf')
    await checkpoint('05-source')
    await btn('确认生成', 'Generate', confirm).click()
    step = 'wait for quiz'
    await expect(page).toHaveURL(/mode=practice/)
    await expect(page.locator('.practice-set article')).toHaveCount(1)
    await expect(page.locator('.job-shelf .done')).toHaveCount(0)
    await expect(page.locator('.study-return')).toHaveAttribute('href', '/library')
    step = 'answer quiz'
    await byName(/B Vertically/).click()
    await expect(page.locator('.quiz-score')).toContainText(text('已加入错题本', 'Saved to mistakes'))
    await expect(page.locator('.practice-set')).toContainText('水平方向')
    await expect(page.locator('.practice-set')).toContainText('02 · Sobel Lab.pdf')
    step = 'reload quiz'
    await page.reload()
    await expect(page.locator('.practice-set article .wrong')).toContainText('Vertically')
    await page
      .locator('.practice-set .question-body .notice')
      .evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await checkpoint('06-practice')
    await btn('只练错题', 'Retry missed').click()
    await byName(/A Horizontally/).click()
    await expect(page.locator('.quiz-score')).toContainText(text('已标记为掌握', 'Marked as mastered'))
    expect(await balance()).toBe(start - 120)

    step = 'flashcards'
    await courseNav('flashcards')
    const flip = () => btn('查看答案', 'Show answer').click()
    const recall = () => btn('记住了', 'Got it').click()
    const nextCard = () => btn('下一张', 'Next').click()
    await btn('英文试答', 'Write in English').click()
    const draft = 'Smoothing before differentiation suppresses noise that could look like edges.'
    await page.locator('.answer-draft textarea').fill(draft)
    await flip()
    await expect(page.locator('.draft-compare')).toContainText(draft)
    await expect(page.locator('.deck-answer')).toContainText('求导会放大噪声')
    await checkpoint('07-recall')
    await recall()
    await byName(/A Mean/).click()
    await nextCard()
    await flip()
    await btn('没记住', 'Again').click()
    await btn('跳过', 'Skip').click()
    await flip()
    await recall()
    const finish = page.locator('.deck-finish')
    await expect(finish).toContainText('50%')
    await expect(finish).toContainText(text('已跳过', 'Skipped'))
    await checkpoint('08-weak')
    await btn('只练待复习的 3 张', 'Review 3 cards').click()
    await byName(/B Median/).click()
    await expect(page.getByText(text('已标记为掌握', 'Marked as mastered'))).toBeVisible()
    await nextCard()
    await expect(page.locator('.deck-subset')).toContainText('3')
    await page.reload()
    await expect(page.locator('.deck-track')).toContainText('2 / 3')
    await expect(page.locator('.deck-subset')).toContainText('3')
    await expect(page.locator('.term-front')).toContainText('Sobel')
    await flip()
    await recall()
    await byName(/A Horizontally/).click()
    await btn('完成', 'Finish').click()
    await expect(finish).toContainText('100%')
    await courseNav('planner')
    const plan = page.locator('.plan-day.current')
    const work = plan.locator('.plan-task')
    await expect(plan).toContainText('0 / 2')
    await expect(page.locator('.plan-shortcuts')).toContainText(text('重练 1 道错题', 'Review 1 mistake'))
    await btn('中英对照', 'Bilingual').click()
    // A student can act on the first bilingual task without scrolling past the course totals.
    await expect(work.first().locator('.reading-line[lang]')).toBeInViewport({ ratio: 1 })
    await expect(plan.locator('.plan-go').first()).toBeInViewport({ ratio: 1 })
    await checkpoint('09-plan')
    await plan.locator('a[href*="week=1"]').click()
    await expect(files).toHaveCount(1)
    await expect(files).toContainText('01 ·')
    await page.locator('.study-return[href*="view=planner"]').click()
    await expect(plan).toContainText('0 / 2')
    await expect(btn('中英对照', 'Bilingual')).toHaveAttribute('aria-pressed', 'true')
    await work.first().click()
    await expect(work.first()).toBeEnabled()
    await expect(plan).toContainText('1 / 2')
    await plan.locator('a[href*="view=quiz"]').click()
    step = 'paper'
    await btn('开始作答', 'Start').first().click()
    await byName(/B Median/).click()
    await btn('下一题', 'Next').click()
    await btn('标记题目', 'Flag question').click()
    await byName(/B Vertically/).click()
    const submit = () =>
      byName(/^(交卷批改|Submit) ·/)
        .last()
        .click()
    await submit()
    await expect(btn('检查已标记 · 第 2 题', 'Check Flagged · Question 2')).toBeVisible()
    await checkpoint('10-check')
    await btn('检查未作答 · 第 3 题', 'Check Unanswered · Question 3').click()
    const essay = page.locator('.question-sheet textarea')
    await essay.fill(draft)
    await submit()
    await btn('检查已标记 · 第 2 题', 'Check Flagged · Question 2').click()
    await expect(page.locator('.question-sheet')).toContainText('Across a vertical edge')
    await btn('下一题', 'Next').click()
    await expect(essay).toHaveValue(draft)
    expect(await balance()).toBe(start - 120)
    await submit()
    await btn('确认交卷', 'Submit paper').click()
    await btn('只看待复核 · 1', 'Show Needs review · 1').click()
    await expect(page.locator('.question-sheet')).toHaveCount(1)
    await expect(page.locator('.question-sheet')).toContainText(draft)
    await expect(page.locator('.question-sheet')).toContainText('求导会放大噪声')
    await btn('只看答错 · 1', 'Show Incorrect · 1').click()
    await expect(page.locator('.question-sheet')).toHaveCount(1)
    await expect(page.locator('.question-sheet')).toContainText('水平方向')
    await expect(page.locator('.question-sheet')).toContainText('Moving horizontally')
    await checkpoint('11-graded')
    await page.locator('.review-jumps a[href*="view=planner"]').click()
    await expect(plan).toContainText('1 / 2')
    await work.last().click()
    await expect(work.last()).toBeEnabled()
    await expect(plan).toContainText('2 / 2')
    await page.locator('.study-path a[href="/dashboard"]').click()
    const shortcut = page.locator('.today-choices a[href*="mode=review"]')
    await expect(page.locator('.plan-resume.finished')).toContainText('2 / 2')
    await expect(shortcut).toContainText(text('重练 2 道错题', 'Review 2 mistakes'))
    await shortcut.click()
    const round = page.locator('.retry-sheet')
    await expect(round).toContainText('1 / 2')
    await expect(round.locator('.choices button')).toHaveCount(4)
    await checkpoint('12-retry')
    for (let i = 0; i < 2; i++) {
      await expect(round).toContainText(i + 1 + ' / 2')
      const isEdge = (await round.locator('article h2').innerText()).includes('vertical edge')
      await byName(isEdge ? /A Horizontally/ : /B Median/, round).click()
      await expect(round).toContainText(text('回答正确，已掌握', 'Correct · Mastered'))
      await (i ? btn('完成', 'Finish', round) : btn('下一题', 'Next', round)).click()
    }
    await expect(round).toContainText(text('本轮 2 题已全部掌握', 'You mastered all 2 questions'))
    await round.locator('a[href*="view=planner"]').click()
    await expect(plan).toContainText('2 / 2')
    await expect(page.locator('.plan-shortcuts')).toContainText(
      text('暂无待复习的错题', 'No mistakes to revisit'),
    )
    await page.reload()
    await expect(plan).toContainText('2 / 2')
    await expect(plan.locator('.plan-won')).toBeVisible()
    await expect(page.locator('.plan-shortcuts')).toContainText(
      text('暂无待复习的错题', 'No mistakes to revisit'),
    )
    await expect(btn('中英对照', 'Bilingual')).toHaveAttribute('aria-pressed', 'true')
    await plan.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await plan.locator('.reading-line[lang]').first().waitFor()
    await checkpoint('13-finish')
    await page.locator('.study-path a[href="/dashboard"]').click()
    await expect(page.locator('.plan-resume.finished')).toContainText('2 / 2')
    await expect(shortcut).toHaveCount(0)
    await checkpoint('14-home-done')
    expect(events.filter((p) => p.endsWith('/exam/submit'))).toHaveLength(1)
    expect(events.filter((p) => p.endsWith('/generate/quiz'))).toHaveLength(1)
    expect(events.filter((p) => p.endsWith('/generate/ask/file/2/stream'))).toHaveLength(1)
    expect(await balance()).toBe(start - 170)
    // Same student and tab. The second course must not inherit an answer, note or bookmark.
    step = 'second course'
    await page.locator('.library-shortcut').click()
    await search.fill('COMP9417 Revision')
    await expect(files).toHaveCount(1)
    await expect(files).toContainText('Revision Notes.pdf')
    await btn('解锁 · 50', 'Unlock · 50').click()
    await btn('确认解锁', 'Confirm unlock').click()
    await expect(page.locator('iframe')).toHaveAttribute('title', 'Revision Notes.pdf')
    await btn('记笔记', 'Take notes').click()
    await expect(editor).toBeVisible({ timeout: 30000 })
    await expect(page.locator('.reading-notes .scoped-course')).toContainText('COMP9417')
    await expect(editor).not.toContainText('Sobel')
    await editor.click()
    await page.keyboard.insertText(
      'Use cross-validation to estimate generalisation. 交叉验证用于估计泛化能力。',
    )
    await expect(page.locator('.reading-notes .note-state.saved')).toBeVisible()
    await checkpoint('15-second-notes')
    await btn('关闭', 'Close', page.getByRole('dialog')).click()
    expect(await balance()).toBe(start - 220)
    await page.locator('.hub-section h2 a').first().click()
    await expect(page).toHaveURL(/courses\/ml\?view=resources/)
    await courseNav('quiz', 'ml')
    await btn('模拟试卷', 'Mock exams').click()
    await byName(/^(生成模拟卷|Generate paper) ·/).click()
    await btn('确认生成', 'Generate').click()
    const chosen = byName(/A Training loss only/)
    const flag = btn('标记题目', 'Flag question')
    const saved = btn('收藏题目', 'Save question')
    await chosen.click({ timeout: 20000 })
    await flag.click()
    await saved.click()
    await expect(saved).toHaveAttribute('aria-pressed', 'true')
    await expect(flag).toHaveAttribute('aria-pressed', 'true')
    await expect(chosen).toHaveAttribute('aria-pressed', 'true')
    expect(await balance()).toBe(start - 320)
    await page.reload()
    await btn('继续作答', 'Resume').click()
    await expect(chosen).toHaveAttribute('aria-pressed', 'true')
    await expect(flag).toHaveAttribute('aria-pressed', 'true')
    await expect(saved).toHaveAttribute('aria-pressed', 'true')
    await checkpoint('16-resume')
    await submit()
    await btn('确认交卷', 'Submit paper').click()
    await btn('只看答错 · 1', 'Show Incorrect · 1').click()
    await expect(page.locator('.question-sheet')).toHaveCount(1)
    await expect(page.locator('.question-sheet')).toContainText('Cross-validation')
    await expect(page.locator('.question-sheet')).toContainText('交叉验证')
    await page.locator('.review-jumps a[href*="view=notes-and-mistakes"]').click()
    await byName(/^(模拟题|Mocks)\s*1$/, page.locator('.mistake-sources')).click()
    await btn('重练错题', 'Practise').click()
    await expect(round).toContainText('1 / 1')
    await byName(/B Cross-validation/, round).click()
    await expect(round).toContainText(text('回答正确，已掌握', 'Correct · Mastered'))
    await checkpoint('17-ml-retry')
    await btn('完成', 'Finish', round).click()
    await round.locator('a[href*="view=planner"]').click()
    await expect(page.locator('.plan-shortcuts')).toContainText(
      text('暂无待复习的错题', 'No mistakes to revisit'),
    )
    await page.locator('.study-path a[href="/dashboard"]').click()
    await page.locator('.library-shortcut').click()
    await search.fill('COMP 9517 Week 2')
    await expect(files).toHaveCount(1)
    await btn('预览', 'Preview').click()
    await btn('记笔记', 'Take notes').click()
    await expect(editor).toContainText('Sobel · Week 2')
    await expect(editor).not.toContainText('交叉验证')
    await btn('关闭', 'Close', page.getByRole('dialog')).click()
    expect(events.filter((p) => p.endsWith('/exam/submit'))).toHaveLength(2)
    expect(events.filter((p) => p.endsWith('/exam/mock/generate'))).toHaveLength(1)
    expect(events.filter((p) => p.endsWith('/unlock'))).toHaveLength(1)
    expect(await balance()).toBe(start - 370)
    console.log(
      'Student journey',
      id,
      lang,
      zone,
      '·',
      stages,
      'screens · 2 courses, 2/2 tasks, no pending mistakes ·',
      start,
      '→',
      await balance(),
    )
  } catch (error) {
    if (evidence)
      await page
        .screenshot({
          path: fileURLToPath(new URL('failure-' + id + '.png', target)),
          animations: 'disabled',
        })
        .catch(() => {})
    console.error(id, step, String(error).slice(0, 1200))
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '(page unavailable)')
      ).slice(-700),
    )
    throw error
  } finally {
    if (issues.length) console.error(id, JSON.stringify(issues).slice(0, 2200))
    await browser.close()
  }
  expect(issues).toEqual([])
}

const server = fork(fileURLToPath(new URL('server.mjs', import.meta.url)), ['--inspection'])
try {
  const origin = await Promise.race([
    once(server, 'message').then(([message]) => message.ready),
    once(server, 'exit').then(() => {
      throw Error('Isolated preview unavailable')
    }),
  ])
  if (origin !== 'http://127.0.0.1:3213') throw Error('Expected private test server')
  if (evidence) await mkdir(target, { recursive: true })
  const selected = profiles.filter((p) => !process.env.EXAM_PROFILE || p.id === process.env.EXAM_PROFILE)
  if (!selected.length) throw Error('Unknown profile')
  for (const profile of selected) await visit(origin, profile)
} finally {
  if (server.connected) server.disconnect()
}
