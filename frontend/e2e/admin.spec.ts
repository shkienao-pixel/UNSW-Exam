import { pick } from './pick'
import { test, expect, capture, fixtures, type Handler } from './fixture'
import type { Page } from '@playwright/test'

const stamp = '2026-08-01T02:40:00Z'
const course = { id: 'vision', code: 'COMP9517', name: '计算机视觉', created_at: stamp, exam_date: null }
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function enter(page: Page, override: Handler) {
  const calls = await fixtures(page, {
    signedIn: false,
    override: (route, call) => {
      if (route.request().headers()['x-admin-secret'] !== 'fixture-secret')
        return route.fulfill({ status: 403, json: { detail: 'Invalid' } })
      if (call.path === '/admin/courses' && call.method === 'GET') return route.fulfill({ json: [course] })
      return override(route, call)
    },
  })
  await page.goto('/admin')
  await page.getByLabel('管理密钥').fill('fixture-secret')
  await btn(page, '验证并进入').click()
  await expect(page.locator('.admin-panel strong', { hasText: 'COMP9517' })).toBeVisible()
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
    'fixture-secret',
  )
  return calls
}
async function go(page: Page, name: string) {
  if (page.viewportSize()!.width <= 900)
    await pick(page.getByRole('combobox', { name: '管理模块' }), { label: name })
  else await btn(page, name).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}
test('admin verifies an ephemeral secret, creates a course and adjusts credits using the receipt', async ({
  page,
}) => {
  const calls = await enter(page, (route, { path, body }) => {
    if (path === '/admin/courses')
      return route.fulfill({ json: { ...course, id: 'alg', ...(body as object) } })
    if (path === '/admin/users')
      return route.fulfill({
        json: [{ id: 'one', email: 'reader@example.test', email_confirmed: false, created_at: stamp }],
      })
    if (path === '/admin/users/credits') return route.fulfill({ json: { one: 80 } })
    if (path.endsWith('/one/credits/adjust'))
      return route.fulfill({ json: { ok: true, user_id: 'one', balance: 129 } })
  })
  await btn(page, '新建课程').click()
  await page.getByLabel('课程代码').fill('COMP9024')
  await expect(page.getByLabel('英文名')).toHaveValue('Data Structures and Algorithms')
  await expect(page.getByLabel('课程名称')).toHaveValue('数据结构与算法')
  await page.getByLabel('课程名称').fill('数据结构与算法')
  await btn(page, '创建').click()
  await expect(page.getByText('数据结构与算法')).toBeVisible()
  expect(calls.find((c) => c.path === '/admin/courses' && c.method === 'POST')?.body).toMatchObject({
    code: 'COMP9024',
    name: 'Data Structures and Algorithms · 数据结构与算法',
  })
  await capture(page, 'admin-courses')
  await go(page, '用户管理')
  await btn(page, '80 积分').click()
  await expect(page.getByRole('dialog')).toContainText('130')
  await btn(page, '确认调整').click()
  await expect(btn(page, '129 积分')).toBeVisible()
  expect(calls.find((c) => c.path.endsWith('credits/adjust'))?.body).toEqual({ action: 'add', amount: 50 })
  await btn(page, '退出管理').click()
  await expect(page.getByLabel('管理密钥')).toHaveValue('')
})
test.describe('course exam time from abroad', () => {
  test.use({ timezoneId: 'Asia/Shanghai' })
  test('Sydney daylight saving gap is blocked and the chosen repeated hour is saved as UTC', async ({
    page,
  }) => {
    const calls = await enter(page, (route, { path, body }) => {
      if (path.endsWith('/exam-date')) return route.fulfill({ json: { ...course, ...(body as object) } })
    })
    await btn(page, '设置考试时间').first().click()
    await page.locator('.date-trigger').click()
    const sheet = page.locator('.date-sheet')
    const day = sheet.getByLabel('日期', { exact: true }),
      time = sheet.getByLabel('时间', { exact: true })
    const confirm = sheet.getByText('确定', { exact: true })
    await sheet.getByText('悉尼', { exact: true }).click()
    await day.fill('2026-10-04')
    await time.fill('02:15')
    await expect(confirm).toBeDisabled()
    await day.fill('2026-04-05')
    await expect(confirm).toBeDisabled()
    await sheet.getByText('UTC+10:00', { exact: true }).click()
    await confirm.click()
    expect(calls.filter((c) => c.path.endsWith('/exam-date'))).toHaveLength(0)
    await btn(page, '保存').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(calls.find((c) => c.path.endsWith('/exam-date'))?.body).toEqual({
      exam_date: '2026-04-04T16:15:00.000Z',
    })
  })
})
test('file review changes week and category, queues extraction and previews questions', async ({ page }) => {
  const file = {
    id: 1,
    file_name: 'Week 1 Lecture.pdf',
    doc_type: 'lecture',
    created_at: stamp,
    status: 'pending',
  }
  const exam = {
    ...file,
    id: 2,
    file_name: 'Final 2025.pdf',
    doc_type: 'past_exam',
    status: 'approved',
    extraction_status: 'done',
  }
  let accepted = false
  const calls = await enter(page, (route, { path, method }) => {
    if (path === '/admin/artifacts')
      return route.fulfill({
        json: route.request().url().includes('status=approved') ? [exam] : accepted ? [] : [file],
      })
    if (path.endsWith('1/week') || path.endsWith('1/doc-type')) return route.fulfill({ json: file })
    if (path.endsWith('/approve')) {
      accepted = true
      return route.fulfill({ json: { ...file, status: 'approved' } })
    }
    if (path.endsWith('/questions') && method === 'GET')
      return route.fulfill({
        json: [
          {
            id: 3,
            question_index: 1,
            question_type: 'short_answer',
            question_text: 'Explain edge detection.',
          },
        ],
      })
    if (path.endsWith('/extract-questions')) return route.fulfill({ json: { ok: true, artifact_id: 2 } })
    if (path.endsWith('/extraction-status'))
      return route.fulfill({ json: { total: 1, done: 0, failed: 0, extracting: 1 } })
  })
  await go(page, '资料审核')
  await pick(page.getByLabel('选择课程', { exact: true }), 'vision')
  await btn(page, '修改分类和周次').click()
  await pick(page.getByRole('dialog').getByLabel('资料分类'), 'tutorial')
  await pick(page.getByLabel('课程周次'), '2')
  await btn(page, '保存').click()
  await btn(page, '通过').click()
  await btn(page, '批准共享').click()
  await expect(page.getByText('暂无符合条件的记录')).toBeVisible()
  expect(calls.find((c) => c.path.endsWith('/week'))?.body).toEqual({ week: 2 })
  expect(calls.find((c) => c.path.endsWith('/doc-type'))?.body).toEqual({ doc_type: 'tutorial' })
  await btn(page, '已通过').click()
  await btn(page, '查看试题').click()
  await expect(page.getByText('Explain edge detection.')).toBeVisible()
  await page.keyboard.press('Escape')
  await capture(page, 'admin-material')
  await btn(page, '重新提取').click()
  expect(calls.some((c) => c.path.endsWith('extract-questions'))).toBe(false)
  await btn(page, '重新提取试题').click()
  await expect(page.getByText(/1 份处理中/)).toBeVisible()
})

test('publishing keeps unsaved work separate, sanitises preview, validates the plan', async ({ page }) => {
  let row: Record<string, unknown> = { status: 'not_generated', content_json: {}, updated_at: null }
  const calls = await enter(page, (route, { path, method, body }) => {
    if (path.endsWith('/admin')) {
      if (method === 'PUT') row = { ...row, ...(body as object), updated_at: stamp }
      return route.fulfill({ json: row })
    }
    if (path === '/admin/planner/vision')
      return method === 'GET'
        ? route.fulfill({ status: 404, json: { detail: 'Blueprint not found' } })
        : route.fulfill({ json: body })
  })
  await go(page, '课程内容')
  await pick(page.getByLabel('选择课程', { exact: true }), 'vision')
  const editor = page.getByLabel('课程内容编辑器')
  const text = '<h1>Sampling</h1><script>window.unsafe=true</script><p>Nyquist</p>'
  await editor.fill(text)
  await btn(page, '退出管理').click()
  await expect(page.getByRole('dialog')).toContainText('未保存')
  await btn(page, '取消').click()
  await go(page, '课程管理')
  await go(page, '课程内容')
  await expect(editor).toHaveValue(text)
  await btn(page, '计划蓝图').click()
  await editor.fill('{')
  await expect(page.getByText(/请检查 JSON/)).toBeVisible()
  await expect(btn(page, '保存蓝图')).toBeDisabled()
  await editor.fill('')
  await btn(page, '填入示例').click()
  await btn(page, '预览').click()
  await expect(page.getByText(/卷积神经网络基础/)).toBeVisible()
  await btn(page, '保存蓝图').click()
  await btn(page, '确认').click()
  await expect(page.locator('.pill', { hasText: '已启用' })).toBeVisible()
  await btn(page, '知识摘要').click()
  await expect(editor).toHaveValue(text)
  await btn(page, '预览').click()
  await expect(page.getByRole('heading', { name: 'Sampling' })).toBeVisible()
  await expect(page.locator('.admin-preview script')).toHaveCount(0)
  await capture(page, 'admin-publish')
  await btn(page, '发布内容').click()
  await btn(page, '确认').click()
  await expect(page.locator('.admin-shell .pill', { hasText: '已发布' })).toBeVisible()
  expect(
    calls.filter((c) => c.path.endsWith('summary/admin') && c.method === 'PUT').map((c) => c.body),
  ).toEqual([{ status: 'published', content_json: { format: 'html', content: text } }])
  await btn(page, '下架内容').click()
  await btn(page, '确认').click()
  await expect(page.locator('.admin-shell .pill', { hasText: '已下架' })).toBeVisible()
})

test('invites, service keys, feedback adoption and order reconciliation stay behind the gate', async ({
  page,
}) => {
  const order = {
    id: 'order-demo',
    user_id: 'one',
    user_email: 'reader@example.test',
    price_cents: 990,
    credits_amount: 200,
    currency: 'aud',
    created_at: stamp,
    status: 'pending',
  }
  let invite = false
  let key = false
  let paid = false
  const calls = await enter(page, (route, { path, method, body }) => {
    const reply = (json: unknown) => route.fulfill({ json })
    if (path === '/admin/invites') {
      const row = { id: 1, code: 'DEMO', max_uses: 3, use_count: 0, created_at: stamp }
      if (method === 'POST') {
        invite = true
        return reply(row)
      }
      return reply(invite ? [row] : [])
    }
    if (path === '/admin/api-keys') {
      const row = { id: 5, provider: 'openai', label: 'Demo key', is_active: true, updated_at: stamp }
      if (method === 'POST') {
        key = true
        return reply(row)
      }
      return reply(key ? [row] : [])
    }
    if (path === '/admin/feedback')
      return reply([
        {
          id: 'r1',
          status: 'pending',
          page_url: '/courses',
          content: '希望可以标记重点。',
          created_at: stamp,
          user_id: 'one',
        },
      ])
    if (path.endsWith('/feedback/r1')) return reply({ id: 'r1', ...(body as object) })
    if (path === '/admin/credit-orders') return reply([{ ...order, status: paid ? 'paid' : 'pending' }])
    if (path.endsWith('/mark-paid')) {
      paid = true
      return reply({ ok: true, order_id: order.id, credits_granted: order.credits_amount })
    }
  })
  await go(page, '邀请码')
  await btn(page, '生成邀请码').click()
  await page.getByLabel('可使用次数').fill('3')
  await btn(page, '生成').click()
  await expect(page.getByText('DEMO', { exact: true })).toBeVisible()
  await go(page, 'API 密钥')
  await btn(page, '添加密钥').click()
  await page.getByRole('dialog').getByLabel('API 密钥', { exact: true }).fill('fictional-key-for-tests')
  await btn(page, '添加并启用').click()
  await expect(page.getByText('Demo key')).toBeVisible()
  await expect(page.locator('body')).not.toContainText('fictional-key-for-tests')
  await go(page, '用户反馈')
  await btn(page, '标记为处理中').click()
  await btn(page, '采纳').click()
  await btn(page, '确认采纳').click()
  await expect(page.locator('.admin-panel .pill')).toHaveText('已采纳')
  await go(page, '充值订单')
  await btn(page, '手动补发').click()
  await expect(page.getByRole('dialog')).toContainText('reader@example.test')
  expect(calls.filter((c) => c.path.endsWith('mark-paid'))).toHaveLength(0)
  await btn(page, '确认补发').click()
  await expect(page.locator('.admin-panel .pill')).toHaveText('已到账')
  expect(calls.filter((c) => c.path.endsWith('mark-paid'))).toHaveLength(1)
  await capture(page, 'admin-orders')
})

test('same-address profiles are separate choices and partial deletion does not repeat successful requests', async ({
  page,
}) => {
  const ids = ['first', 'other', 'unselected']
  const removed: string[] = []
  const calls = await enter(page, (route, call) => {
    if (call.path === '/admin/users')
      return route.fulfill({
        json: ids.map((id) => ({ id, email: 'same@example.com', email_confirmed: false, created_at: stamp })),
      })
    if (call.path === '/admin/users/credits') return route.fulfill({ json: {} })
    if (call.method === 'DELETE') {
      const id = call.path.split('/').at(-1)!
      expect(route.request().headers()['x-expected-email']).toBe('same%40example.com')
      expect(new URL(route.request().url()).search).toBe('')
      removed.push(id)
      if (removed.length === 2) return route.fulfill({ status: 503, json: { detail: 'Unavailable' } })
      return route.fulfill({ json: { ok: true, id } })
    }
  })
  await go(page, '用户管理')
  const rows = page.getByRole('button', { name: '删除用户 same@example.com' })
  await expect(rows).toHaveCount(3)
  await rows.first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('checkbox')).toHaveCount(2)
  await expect(dialog.getByRole('checkbox', { name: /unselected/ })).not.toBeChecked()
  await dialog.getByRole('checkbox', { name: /other/ }).check()
  await btn(page, '确认删除 2 个账号').click()
  await expect(dialog).toContainText('已删除 1 个账号')
  await expect(dialog.getByRole('checkbox')).toHaveCount(1)
  await btn(page, '确认删除').click()
  await expect(dialog).toHaveCount(0)
  await expect(rows).toHaveCount(1)
  expect(removed).toEqual(['other', 'first', 'first'])
  expect(calls.filter((c) => c.path.endsWith('/unselected'))).toHaveLength(0)
})
