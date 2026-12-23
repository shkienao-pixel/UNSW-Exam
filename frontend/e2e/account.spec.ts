import { test, expect, fixtures } from './fixture'

test('a spent invitation can be replaced after verification without registering again', async ({ page }) => {
  const calls = await fixtures(page, {
    signedIn: false,
    override: (route, { path }) => {
      if (path === '/auth/verify-otp')
        return route.fulfill({ status: 403, json: { detail: 'INVITE_REQUIRED' } })
    },
  })
  await page.goto('/register?mode=otp&email=learner%40example.test')
  await page.getByLabel('验证码').fill('123456')
  await page.getByText('验证并登录').click()
  await expect(page.getByText(/邮箱已验证/)).toBeVisible()
  await expect(page.getByLabel('邮箱')).toHaveValue('learner@example.test')
  await page.getByLabel('邀请码').fill('  SECOND  ')
  await page.locator('#password').fill('example-password')
  await page.getByText('激活并登录').click()
  await expect(page.getByRole('heading', { name: '我的课程' })).toBeVisible()
  expect(calls.find((c) => c.path === '/auth/login')?.body).toEqual({
    email: 'learner@example.test',
    password: 'example-password',
    invite_code: 'SECOND',
  })
  expect(calls.some((c) => c.path === '/auth/register')).toBe(false)
})

test('receipt outages lead to verification and then sign in, without another OTP', async ({ page }) => {
  const calls = await fixtures(page, {
    signedIn: false,
    override: (route, { path }) => {
      if (path === '/auth/register')
        return route.fulfill({ status: 503, json: { detail: 'REGISTRATION_PENDING' } })
      if (path === '/auth/verify-otp')
        return route.fulfill({ status: 503, json: { detail: 'ACTIVATION_UNAVAILABLE' } })
    },
  })
  await page.goto('/register')
  await page.getByLabel('邮箱').fill('learner@example.test')
  await page.getByLabel('邀请码').fill('demo')
  await page.locator('#password').fill('example-password')
  await page.locator('#confirm').fill('example-password')
  await page.getByRole('button', { name: '注册', exact: true }).click()
  await expect(page.getByText(/验证码已发送/)).toBeVisible()
  await page.getByLabel('验证码').fill('12345678')
  await page.getByText('验证并登录').click()
  await expect(page.getByText(/邮箱已验证/)).toBeVisible()
  await expect(page.getByLabel('邀请码')).toHaveCount(0)
  await page.locator('#password').fill('example-password')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByRole('heading', { name: '我的课程' })).toBeVisible()
  expect(calls.filter((c) => c.path === '/auth/verify-otp')).toHaveLength(1)
  expect(calls.some((c) => c.path === '/auth/resend-otp')).toBe(false)
})

test('a server-confirmed guest stays read only despite a missing local role', async ({ page }) => {
  const calls = await fixtures(page, {
    override: (route, { path }) => {
      if (path === '/auth/me')
        return route.fulfill({ json: { id: 'guest', email: 'guest@example.test', is_guest: true } })
      if (path.endsWith('/outputs')) return route.fulfill({ json: [] })
    },
  })
  await page.goto('/courses/vision?view=flashcards')
  await expect(page.getByText(/仅在本页练习/)).toBeVisible()
  await page.getByText('查看答案').click()
  await page.getByText('没记住').click()
  expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0)
})

test('a delayed or rejected refresh does not loop on restoration', async ({ page }) => {
  await page.addInitScript(() => {
    if (location.pathname === '/dashboard') {
      localStorage.setItem('access_token', 'first')
      localStorage.setItem('refresh_token', 'refresh-first')
    }
  })
  const calls = await fixtures(page, {
    signedIn: false,
    override: (route, { path }) => {
      if (path === '/auth/me' || path === '/auth/refresh')
        return route.fulfill({ status: 401, json: { detail: 'Invalid or expired token' } })
    },
  })
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/login/)
  await expect(page.locator('#password')).toBeVisible()
  expect(calls.filter((c) => c.path === '/auth/refresh')).toHaveLength(1)
  expect(await page.evaluate(() => localStorage.getItem('refresh_token'))).toBeNull()
})

test('email recovery clears the fragment and updates the password only after validation', async ({
  page,
}) => {
  let updates = 0
  const calls = await fixtures(page, {
    signedIn: false,
    override: (route, call) => {
      if (call.path === '/auth/reset-password') {
        updates++
        expect(call.body).toMatchObject({ access_token: 'temporary-example' })
        expect(route.request().headers().authorization).toBeUndefined()
        if (updates === 1) return route.fulfill({ status: 422, json: { detail: 'PASSWORD_REJECTED' } })
        return route.fulfill({ json: { message: 'OK' } })
      }
    },
  })
  await page.goto('/forgot-password')
  await page.locator('input[name="email"]').fill('test@example.org')
  await page.getByRole('button', { name: '发送重置链接' }).click()
  await expect(page.getByText(/请检查邮箱/)).toBeVisible()
  await page.goto('/reset-password#type=recovery&access_token=temporary-example&refresh_token=unused-example')
  await expect(page.locator('#password')).toBeVisible()
  await expect(page).toHaveURL(/\/reset-password$/)
  await page.locator('#password').fill('example-password')
  await page.locator('#confirm').fill('different-password')
  const update = page.getByRole('button', { name: '更新密码', exact: true })
  await update.click()
  await expect(page.getByText(/两次输入的密码不一致/)).toBeVisible()
  expect(updates).toBe(0)
  await page.locator('#confirm').fill('example-password')
  await update.click()
  await expect(page.getByText(/请换一个更强的密码/)).toBeVisible()
  await page.locator('#password').fill('new-example-password')
  await page.locator('#confirm').fill('new-example-password')
  await update.click()
  await expect(page.getByText('密码已更新')).toBeVisible()
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
    'temporary-example',
  )
  expect(calls.filter((c) => c.path === '/auth/request-reset')).toHaveLength(1)
  expect(updates).toBe(2)
  await expect(page).toHaveURL(/\/login$/)
})

test('a missing or expired recovery session offers a fresh link', async ({ page }) => {
  await fixtures(page, {
    signedIn: false,
    override: (route, call) => {
      if (call.path === '/auth/reset-password')
        return route.fulfill({ status: 401, json: { detail: 'Reset link is invalid' } })
    },
  })
  await page.goto('/reset-password#type=signup&access_token=example')
  const request = page.getByRole('link', { name: '重新申请' })
  await expect(request).toBeVisible()
  await page.goto('/login')
  await page.goto('/reset-password#type=recovery&access_token=expired-example')
  await page.locator('#password').fill('replacement-pass')
  await page.locator('#confirm').fill('replacement-pass')
  await page.getByRole('button', { name: '更新密码' }).click()
  await expect(request).toBeVisible()
  await request.click()
  await expect(page).toHaveURL(/\/forgot-password$/)
})
