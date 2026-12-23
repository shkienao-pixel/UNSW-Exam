import { capture, expect, fixtures, test } from './fixture'

const entries = [
  {
    id: '1',
    type: 'purchase',
    ref_id: 'unrelated',
    amount: 1000,
    note: null,
    created_at: '2026-03-02T02:03:00Z',
  },
  { id: '2', type: 'gen_quiz', amount: -100, note: null, created_at: '2026-03-01T02:03:00Z' },
]
test('checkout amounts, rates, and unavailable checkout', async ({ page }) => {
  const calls = await fixtures(page, {
    override: (r, { path }) => {
      if (path === '/credits/transactions') return r.fulfill({ json: entries })
      if (path === '/credits/checkout') return r.fulfill({ status: 503, json: { detail: 'Unavailable' } })
    },
  })
  await page.goto('/credits')
  await expect(page.getByText('生成一组随堂练习')).toBeVisible()
  await page.getByRole('button', { name: /3,000 积分/ }).click()
  await capture(page, 'credits')
  await page.getByRole('button', { name: '积分怎么用' }).click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByText('解锁一份真题')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /前往支付.*24.90/ }).click()
  await expect(page.getByText('服务暂时不可用，请稍后重试')).toBeVisible()
  const url = new URL(page.url())
  expect(calls.filter((c) => c.path === '/credits/checkout').map((c) => c.body)).toEqual([
    {
      package: '3000',
      success_url: url.origin + '/credits?pay=success',
      cancel_url: url.origin + '/credits?pay=cancel',
    },
  ])
})
test('a redirect cannot claim success without a matching ledger entry', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('checkout:student', 'cs_latest'))
  let granted = false
  await fixtures(page, {
    override: (r, { path }) => {
      if (path === '/credits/transactions')
        return r.fulfill({
          json: granted
            ? [{ ...entries[0], id: '3', ref_id: 'cs_latest', amount: 3000 }, ...entries]
            : entries,
        })
      if (path === '/credits/balance') return r.fulfill({ json: { balance: granted ? 4200 : 1200 } })
    },
  })
  await page.goto('/credits?pay=success')
  await expect(page.getByText('生成一组随堂练习')).toBeVisible()
  await expect(page.getByText(/已从收银台返回/)).toBeVisible()
  await expect(page.getByText(/积分已到账/)).toHaveCount(0)
  granted = true
  await page.getByRole('button', { name: '刷新明细' }).click()
  await expect(page.getByText('积分已到账 +3,000')).toBeVisible()
  await expect(page.locator('.credit-total')).toContainText('4,200')
})
test('guest never starts a checkout', async ({ page }) => {
  const calls = await fixtures(page, { guest: true })
  await page.goto('/credits')
  await expect(page.getByText('注册后可管理积分')).toBeVisible()
  expect(calls.filter((c) => c.path.startsWith('/credits/'))).toEqual([])
})
