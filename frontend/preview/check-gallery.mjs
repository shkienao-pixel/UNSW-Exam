// Verify the exported, server-free gallery independently of the app and preview servers.
import assert from 'node:assert/strict'
import { chromium, webkit } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { screens } from './screens.mjs'

const url = process.argv[2]
  ? pathToFileURL(process.argv[2])
  : new URL('../../docs/preview/index.html', import.meta.url)
const sizes = [
  [1440, 960],
  [1024, 760],
  [820, 1024],
  [390, 844],
  [320, 653],
]
const ids = screens.map((screen) => screen.id)

async function inspect(browser, width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme: width === 390 ? 'dark' : 'light',
    isMobile: width < 500,
    hasTouch: width <= 820,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(/^https?:/, (route) => {
    errors.push('Unexpected network request ' + route.request().url())
    return route.abort()
  })
  page.setDefaultTimeout(5000)
  try {
    await page.goto(url.href)
    if (process.argv[2]) {
      assert.deepEqual(
        await page
          .locator('link[href], img[src], script[src]')
          .evaluateAll((entries) =>
            entries.map((el) => el.src ?? el.href).filter((src) => !src.startsWith('data:')),
          ),
        [],
      )
    }
    const entries = await page
      .locator('nav button')
      .evaluateAll((rows) => rows.map((row) => row.dataset.screen))
    assert.deepEqual(entries, ids, 'Regenerate the gallery after changing the screen list.')
    const checkFrame = async () => {
      const state = await page.locator('#screen').evaluate(async (img) => {
        await img.decode()
        const r = img.getBoundingClientRect()
        return {
          overflow: document.documentElement.scrollWidth - innerWidth,
          clipped: r.left < 0 || r.right > innerWidth + 1 || r.top < 0 || r.bottom > innerHeight + 1,
          aspect: Math.abs(r.width / r.height - img.naturalWidth / img.naturalHeight),
          ready: r.width > 150 && r.height > 120,
        }
      })
      assert.ok(
        !state.clipped && state.ready && state.aspect < 0.005 && state.overflow <= 1,
        JSON.stringify(state),
      )
    }
    await checkFrame()
    await page.locator('#next').click()
    await page.keyboard.press('ArrowRight')
    assert.ok(page.url().endsWith('/' + ids[2]))
    await page.locator('[data-mode=desktop]').click()
    if (width <= 820) {
      const jump = page.getByRole('button', { name: '跳到页面' })
      await jump.click()
      await page.keyboard.press('Escape')
      await page.locator('#catalog').waitFor({ state: 'hidden' })
      await page.locator('#jump[aria-expanded="false"]:focus').waitFor()
      await jump.click()
      await page.locator('#search').fill('试答')
      assert.ok(await page.locator('[data-screen=recall]').isVisible())
      await page.locator('#search').fill('dashboard')
    }
    await page.locator('nav button[data-screen=dashboard]').click()
    await page.locator('#catalog').waitFor({ state: 'hidden' })
    assert.ok(page.url().endsWith('#desktop/dashboard'))
    assert.equal(
      await page.locator('.live').getAttribute('href'),
      'http://127.0.0.1:3212/__preview/?page=dashboard',
    )
    await page.locator('#enlarge').click()
    await page.locator('#detail[open]').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('#detail').waitFor({ state: 'hidden' })
    await page.locator('#enlarge:focus').waitFor()
    await page.locator('[data-mode=phone]').click()
    await page.reload()
    assert.ok(page.url().endsWith('#phone/dashboard'))
    await checkFrame()
    if (width === 1440) {
      for (const mode of ['desktop', 'phone']) {
        const broken = await page.evaluate(
          async ({ mode, ids }) => {
            const expected = mode === 'desktop' ? [1440, 960] : [390, 844]
            const invalid = []
            for (const id of ids) {
              const img = new Image()
              const name = id + '-' + mode + '.webp'
              img.src = window.examAssets?.[name] ?? 'screens/' + name
              await img.decode()
              if (img.naturalWidth !== expected[0] || img.naturalHeight !== expected[1]) invalid.push(id)
            }
            return invalid
          },
          { mode, ids },
        )
        assert.deepEqual(broken, [])
      }
    }
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    for (const [width, height] of sizes) await inspect(browser, width, height)
    console.log(engine.name(), sizes.length, 'viewports,', ids.length * 2, 'images verified')
  } finally {
    await browser.close()
  }
}
