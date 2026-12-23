// Compare cold page loads of local production builds. Use the same data and browser for both.
import { chromium } from '@playwright/test'
import { fixtures } from '../e2e/fixture.ts'

const port = process.argv[2] ?? '3210'
if (!/^\d+$/.test(port) || +port < 1 || +port > 65535) throw new Error('Expected a local port')
const origin = 'http://127.0.0.1:' + port
const pages = [
  ['landing', '/', /体验示例课程|开始探索/],
  ['dashboard', '/dashboard', /COMP9024/],
  ['flashcards', '/courses/vision?view=flashcards', /What does a Sobel/],
  ['materials', '/courses/vision?view=resources', /Week-01-Fundamentals\.pdf/],
  ['papers', '/courses/vision?view=quiz', /Final Exam 2025 T2/],
  ['admin', '/admin', /管理密钥|管理员密钥/],
]

// Older builds fetch course details, enrollment and study scopes independently.
function example(route, { path }) {
  const ok = (json) => route.fulfill({ json })
  if (path === '/courses/vision')
    return ok({
      id: 'vision',
      name: '计算机视觉',
      code: 'COMP9517',
      exam_date: new Date(Date.now() + 2 * 86400000).toISOString(),
    })
  if (path === '/enrollments/check/vision') return ok({ enrolled: true, term: 'T3', year: 2026 })
  if (path.endsWith('/scope-sets') || path.endsWith('/mock/sessions')) return ok([])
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
}

async function coldLoad(browser, name, path, ready) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    colorScheme: 'dark',
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  })
  const issues = []
  try {
    await fixtures(page, { signedIn: name !== 'landing', override: example })
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.fallback() : route.abort(),
    )
    page.on('pageerror', (e) => issues.push(e.message))
    page.on('response', (response) => {
      const url = new URL(response.url())
      if (url.origin === origin && response.status() >= 400)
        issues.push(url.pathname + ' ' + response.status())
    })
    await page.goto(origin + path)
    await page.getByText(ready).first().waitFor({ state: 'attached', timeout: 15000 })
    await page.waitForLoadState('networkidle')
    if (issues.length) throw new Error(name + ' failed: ' + issues.join(', '))
    const size = await page.evaluate(() => {
      const entries = performance
        .getEntriesByType('resource')
        .filter((r) => new URL(r.name).pathname.startsWith('/_next/static/'))
      const body = (ext) =>
        entries
          .filter((r) => new URL(r.name).pathname.endsWith(ext))
          .reduce((n, r) => n + r.encodedBodySize, 0)
      return { js: body('.js'), css: body('.css') }
    })
    if (!size.js || !size.css) throw new Error('Missing script or style measurement for ' + name)
    return { ...size, bytes: size.js + size.css }
  } finally {
    await page.close()
  }
}

const browser = await chromium.launch()
try {
  const report = {
    browser: browser.version(),
    viewport: '390x844',
    bytes: 'encodedBodySize of top-frame Next.js scripts and styles',
    pages: {},
  }
  for (const [name, path, ready] of pages) {
    const runs = []
    for (let i = 0; i < 3; i++) runs.push(await coldLoad(browser, name, path, ready))
    const median = runs.map((r) => r.bytes).sort((a, b) => a - b)[1]
    report.pages[name] = { path, median, runs }
    console.error(name, Math.round(median / 1024), 'KiB')
  }
  console.log(JSON.stringify(report, null, 2))
} finally {
  await browser.close()
}
