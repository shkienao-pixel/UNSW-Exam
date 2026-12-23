/** Capture the real app over loopback with synthetic data. No production sign-in or API. */
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import sharp from 'sharp'
import { screens } from './screens.mjs'

const require = createRequire(import.meta.url)
const axe = require.resolve('axe-core/axe.min.js')
const exportGallery = process.argv.includes('--gallery')
const root = new URL('../../docs/preview/', import.meta.url)
const only = new Set((process.env.EXAM_SCREEN || '').split(',').filter(Boolean))
const modes = [
  { width: 1440, height: 960, name: 'desktop', colorScheme: 'light' },
  { width: 390, height: 844, name: 'phone', colorScheme: 'dark' },
]
if (!exportGallery)
  modes.push(
    { width: 320, height: 710, name: 'small', colorScheme: 'light' },
    { width: 820, height: 1024, name: 'tablet', colorScheme: 'dark' },
  )
const issues = []
let count = 0

async function inspect(browser, origin, screen, mode) {
  const { width, height, name, colorScheme } = mode
  const id = screen.id + '-' + name
  const issue = (problem) => {
    issues.push({ id, problem })
    console.error(id, JSON.stringify(problem).slice(0, 700))
  }
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: width <= 430,
    hasTouch: width <= 820,
    colorScheme,
    reducedMotion: 'reduce',
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  })
  page.setDefaultTimeout(8000)
  try {
    page.on('pageerror', (e) => issue(e.message))
    page.on('response', (res) => {
      if (res.status() >= 400) issue([res.status(), new URL(res.url()).pathname])
    })
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue()
      issue('Blocked external request to ' + url.hostname)
      return route.abort()
    })
    await page.addInitScript((role) => {
      localStorage.setItem('ui_lang', 'zh')
      if (role) {
        localStorage.setItem('access_token', 'preview-' + role)
        localStorage.setItem('refresh_token', 'preview-' + role)
        if (role === 'guest') localStorage.setItem('user_role', role)
      }
    }, screen.role)
    await page.goto(origin + screen.path, { waitUntil: 'domcontentloaded' })
    await page.locator('main').first().waitFor({ state: 'attached' })
    await page.waitForLoadState('networkidle')
    if (new URL(page.url()).pathname !== screen.path.split('?')[0]) throw Error('Unexpected redirect')
    if (screen.prepare) await screen.prepare(page)
    // A dynamic panel may mount a second loader after the initial navigation has settled.
    await page.locator('.loading-state').first().waitFor({ state: 'hidden' })
    await page.waitForLoadState('networkidle')
    await page.locator('.loading-state').first().waitFor({ state: 'hidden' })
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all(
        Array.from(document.images)
          .filter((img) => img.loading !== 'lazy')
          .map((img) => img.decode()),
      )
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    await page.addScriptTag({ path: axe })
    const result = await page.evaluate(async () => {
      const run = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
      })
      const problems = run.violations.map((v) => ({
        rule: v.id,
        examples: v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary]),
      }))
      const overflow = document.documentElement.scrollWidth - innerWidth
      if (overflow > 0) problems.push({ overflow })
      if (!document.body.innerText.trim() || document.querySelector('.loading-state'))
        problems.push({ loading: true })
      return problems
    })
    for (const finding of result) issue(finding)
    if (exportGallery) {
      const shot = await page.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css' })
      await sharp(shot)
        .webp({ quality: 91, effort: 5, smartSubsample: true })
        .toFile(fileURLToPath(new URL('screens/' + id + '.webp', root)))
    }
    count += 1
    console.log(id, 'inspected')
  } catch (e) {
    issue(e.message)
  } finally {
    await page.close()
  }
}
const server = fork(fileURLToPath(new URL('server.mjs', import.meta.url)), ['--inspection'])
let browser
try {
  const origin = await Promise.race([
    once(server, 'message').then(([message]) => message.ready),
    once(server, 'exit').then(() => {
      throw Error('Private preview did not start')
    }),
  ])
  if (origin !== 'http://127.0.0.1:3213') throw Error('Expected an isolated loopback server')
  if (exportGallery) await mkdir(new URL('screens/', root), { recursive: true })
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined })
  const selected = screens.filter((screen) => !only.size || only.has(screen.id))
  if (!selected.length) throw Error('Screen filter matched no examples')
  for (const mode of modes) {
    // Do not carry example credits, saved notes or flags into another viewport.
    const reset = await fetch(origin + '/__preview/reset', { method: 'POST' })
    if (!reset.ok) throw Error('Unable to reset inspection fixtures')
    for (const screen of selected) await inspect(browser, origin, screen, mode)
  }
  if (exportGallery && !only.size && count === modes.length * screens.length) {
    const index = screens.map(({ id, title, group, note }) => ({ id, title, group, note }))
    await writeFile(
      new URL('screens.js', root),
      'window.examScreens = ' + JSON.stringify(index, null, 2) + '\n',
    )
  }
  console.log('Inspected', count, 'screens. Findings', issues.length)
  if (issues.length) process.exitCode = 1
} finally {
  if (browser) await browser.close()
  if (server.connected) server.disconnect()
}
