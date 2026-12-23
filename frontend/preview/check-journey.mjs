import { chromium, webkit } from '@playwright/test'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { strict as assert } from 'node:assert'
const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const url = pathToFileURL(process.argv[2]).href
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch()
  try {
    for (const [width, height] of [
      [1440, 960],
      [820, 1024],
      [390, 844],
      [320, 650],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height },
        hasTouch: width < 900,
        isMobile: width < 500,
        colorScheme: width === 390 || width === 820 ? 'dark' : 'light',
        reducedMotion: 'reduce',
      })
      const page = await context.newPage()
      page.setDefaultTimeout(3500)
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('request', (r) => {
        if (!/^(file|data|blob):/.test(r.url())) errors.push('Remote request')
      })
      await page.goto(url)
      const validate = async () => {
        const d = await page.evaluate(async () => {
          await document.querySelector('#capture').decode()
          return {
            overflow: document.documentElement.scrollWidth - innerWidth,
            nav: document.querySelectorAll('#list li').length,
            profile: document.querySelectorAll('[aria-pressed=true]').length,
            current: document.querySelectorAll('[aria-current=step]').length,
          }
        })
        assert.deepEqual(d, { overflow: 0, nav: 19, profile: 1, current: 1 })
      }
      await validate()
      const profiles = page.locator('#switch button')
      const items = page.locator('#list button')
      const proof = async (key) => {
        if (process.argv.includes('--evidence'))
          await page.screenshot({
            path: fileURLToPath(
              new URL(
                '../../.work/report-' + key + '-' + engine.name() + '-' + width + '.png',
                import.meta.url,
              ),
            ),
          })
      }
      await proof('home')
      await page.locator('#next').click()
      assert.match(page.url(), /01b-exams$/)
      await page.keyboard.press('ArrowLeft')
      assert.match(page.url(), /01-home$/)
      await items.nth(4).click()
      await validate()
      await page.locator('#image').click()
      assert.equal(await page.locator('dialog[open]').count(), 1)
      await page.keyboard.press('Escape')
      await page.locator('dialog').waitFor({ state: 'hidden' })
      await page.reload()
      await validate()
      assert.match(page.url(), /03b-notes$/)
      await proof('note')
      for (let i = 0; i < 4; i++) {
        await profiles.nth(i).click()
        await validate()
        if (width === 1440) {
          const result = await page.evaluate(async () => {
            const set = JSON.parse(document.getElementById('tested').textContent)
            const k = document.querySelector('#switch [aria-pressed=true]').textContent.trim().split(' ')[0]
            const selected = set.profiles.find(([, v]) => v === k)
            if (!selected) return false
            for (const src of set.images[selected[0]]) {
              const probe = new Image()
              probe.src = src
              await probe.decode()
              if (probe.naturalWidth !== selected[4] || probe.naturalHeight !== selected[5]) return false
            }
            return true
          })
          assert.equal(result, true)
        }
      }
      await items.last().click()
      await validate()
      assert.match(page.url(), /17-ml-retry$/)
      assert.ok(await page.locator('#next').isDisabled())
      await page.addScriptTag({ path: axe })
      const results = await page.evaluate(async () => {
        const found = await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
        })
        return found.violations.map((v) => [v.id, v.nodes[0].target, v.nodes[0].failureSummary])
      })
      assert.deepEqual(errors, [])
      assert.deepEqual(results, [])
      await context.close()
      console.log(engine.name(), width, 'offline report OK')
    }
  } finally {
    await browser.close()
  }
}
