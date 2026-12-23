import { test, expect, fixtures } from './fixture'

test('language and reduced motion persist from the landing to sign in', async ({ page, isMobile }) => {
  await fixtures(page, { signedIn: false })
  await page.setViewportSize(isMobile ? { width: 320, height: 710 } : { width: 820, height: 1024 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Switch to English' }).first().click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', isMobile ? 320 : 820)
  await page.goto('/login')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('button', { name: '切换至中文' })).toBeVisible()
  await expect(page.getByRole('main')).toHaveCount(1)
  expect(await page.locator('body').evaluate((el) => el.getAnimations({ subtree: true }).length)).toEqual(0)
  await page.getByRole('button', { name: '切换至中文' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  await expect(page.getByLabel('邮箱')).toBeVisible()
})

test('keyboard access to the main content at the narrowest phone and tablet widths', async ({
  page,
  isMobile,
  browserName,
}) => {
  await fixtures(page)
  await page.addInitScript(() => localStorage.setItem('ui_lang', 'en'))
  await page.setViewportSize(isMobile ? { width: 320, height: 710 } : { width: 820, height: 1024 })
  await page.goto('/courses/vision?view=flashcards')
  const answer = page.getByRole('button', { name: 'Show answer', exact: true })
  await expect(answer).toBeInViewport({ ratio: 1 })
  // With the default macOS WebKit keyboard settings, Option+Tab includes links.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  if (isMobile) {
    const menu = page.getByRole('button', { name: 'Open menu' })
    await menu.focus()
    await page.keyboard.press('Enter')
    const drawer = page.getByRole('dialog', { name: 'Menu' })
    await expect(drawer).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(drawer).not.toBeVisible()
    await expect(menu).toBeFocused()
  } else {
    await page.getByRole('button', { name: 'Toggle sidebar' }).click()
    await expect(answer).toBeInViewport({ ratio: 1 })
  }
  await answer.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Edges', { exact: true })).toBeVisible()
})
