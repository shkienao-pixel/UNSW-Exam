import { pick } from './pick'
import { test, expect, capture, fixtures, type Handler } from './fixture'
const endpoint = '/courses/vision/scope-sets'
const group = { id: 42, name: 'Week 1', course_id: 'vision', is_default: false, artifact_ids: [1, 2, 123] }
const groups: Handler = (route, call) => {
  if (call.path === endpoint)
    return route.fulfill({ json: [{ ...group, id: 1, is_default: true, name: 'All Files' }, group] })
}

test('build and rename a file group, save unlocked materials and delete only the group', async ({ page }) => {
  let saved: typeof group | null = null
  const calls = await fixtures(page, {
    override(route, { path, method, body }) {
      if (!path.startsWith(endpoint)) return
      const data = body as { name: string; artifact_ids: number[] }
      if (method === 'GET') return route.fulfill({ json: saved ? [saved] : [] })
      if (method === 'DELETE') {
        saved = null
        return route.fulfill({ json: { ok: true, id: 42 } })
      }
      if (method === 'POST') saved = { ...group, name: data.name, artifact_ids: [] }
      if (method === 'PATCH' && saved) saved = { ...saved, name: data.name }
      if (method === 'PUT' && saved) saved = { ...saved, artifact_ids: data.artifact_ids }
      return route.fulfill({ json: saved })
    },
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/courses/vision?view=resources')
  await button('资料分组').click()
  await button('新建分组').click()
  await page.getByLabel('分组名称').fill('复习课')
  await button('创建并选文件').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('checkbox')).toHaveCount(1)
  await expect(dialog.getByText('Revision.pdf')).toHaveCount(0)
  await dialog.getByRole('checkbox', { name: /Week-01/ }).check()
  await capture(page, 'group-editor')
  await button('保存分组').click()
  await expect(dialog).toContainText('1 份可用资料')
  expect(calls.find((c) => c.path === endpoint + '/42/items')?.body).toEqual({ artifact_ids: [1] })
  await button('重命名 复习课').click()
  await page.getByLabel('分组名称').fill('期末复习')
  await button('保存分组').click()
  await button('删除 期末复习').click()
  await expect(dialog).toContainText('保留全部原文件')
  await button('删除分组').click()
  await expect(dialog).toContainText('分组已删除')
  expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual([endpoint + '/42'])
})

for (const [kind, view] of [
  ['flashcards', 'flashcards'],
  ['quiz', 'quiz&mode=practice'],
] as const) {
  test(kind + ' uses the confirmed file IDs and refuses a blank selection', async ({ page }) => {
    const calls = await fixtures(page, {
      override(route, call) {
        if (call.path.endsWith('/generate/quiz')) return route.fulfill({ json: { job_id: 'submitted' } })
        if (call.path.endsWith('/jobs/submitted')) return route.fulfill({ json: { status: 'processing' } })
        return groups(route, call)
      },
    })
    await page.goto('/courses/vision?view=' + view)
    await page.getByRole('button', { name: /生成新一组/ }).click()
    const dialog = page.getByRole('dialog')
    const confirm = dialog.getByRole('button', { name: '确认生成' })
    await dialog.getByRole('button', { name: '指定资料' }).click()
    await expect(confirm).toBeDisabled()
    await pick(dialog.getByLabel('从分组选择'), '42')
    await expect(dialog.getByRole('checkbox')).toBeChecked()
    await expect(dialog).toContainText('已选 1 / 1 份')
    await capture(page, 'sources-' + kind)
    await confirm.click()
    const requests = () => calls.filter((c) => c.path.endsWith('/generate/' + kind))
    await expect.poll(() => requests().length).toBe(1)
    expect(requests()[0].body).toEqual({ artifact_ids: [1] })
  })
}
test('source selection controls both evidence and conversation history, including missing evidence', async ({
  page,
}) => {
  const jobs: unknown[] = []
  const calls = await fixtures(page, {
    override(route, call) {
      if (call.path === '/courses/vision/generate/translate') {
        const { texts } = call.body as { texts: string[] }
        return route.fulfill({ json: { translations: texts.map((t) => t.replace('回答 ', 'Answer ')) } })
      }
      if (call.path.endsWith('/ask/stream')) {
        jobs.push(call.body)
        const event =
          jobs.length === 3
            ? { type: 'error', code: 'NO_STUDY_MATERIAL', message: 'missing' }
            : { type: 'done', answer: '回答 ' + jobs.length, sources: [], image_url: null }
        return route.fulfill({
          contentType: 'text/event-stream',
          body: 'data: ' + JSON.stringify(event) + '\n\n',
        })
      }
      return groups(route, call)
    },
  })
  await page.goto('/courses/vision?view=flashcards')
  await page.getByRole('button', { name: 'AI 问答', exact: true }).click()
  const ask = async (value: string) => {
    await page.getByLabel('输入问题').fill(value)
    await page.getByRole('button', { name: '发送', exact: true }).click()
  }
  const open = () => page.getByRole('button', { name: /^问答资料范围/ }).click()
  await ask('First')
  await expect(page.getByText('回答 1')).toBeVisible()
  await open()
  const choices = page.getByRole('dialog', { name: '问答资料范围' })
  await expect(choices.getByRole('button', { name: /Week 1/ })).toBeVisible()
  await capture(page, 'question-sources')
  await choices.getByRole('button', { name: /Week 1/ }).click()
  await ask('Grouped')
  await expect(page.getByText('回答 2')).toBeVisible()
  expect(jobs[1]).toMatchObject({
    scope_set_id: 42,
    context_mode: 'materials',
    require_context: true,
    history: [],
  })
  await open()
  await choices.getByRole('button', { name: /复习总结/ }).click()
  await ask('Missing')
  await expect(page.getByText(/未扣积分/)).toBeVisible()
  expect(jobs[2]).toMatchObject({ context_mode: 'revision', require_context: true, history: [] })
  await open()
  await choices.getByRole('button', { name: /直接问答/ }).click()
  await ask('Return')
  await expect(page.getByText('回答 4')).toBeVisible()
  expect(jobs[3]).toMatchObject({
    context_mode: 'all',
    history: [
      { role: 'user', content: 'First' },
      { role: 'assistant', content: '回答 1' },
    ],
  })
  await expect(page.getByText('Answer 4', { exact: true })).toBeVisible()
  const posts = calls.filter((c) => c.method === 'POST')
  // Old replies only need a display translation. Neither the missing source
  // nor translated text should generate another paid question or enter history.
  expect(posts.filter((c) => c.path === '/courses/vision/generate/translate').map((c) => c.body)).toEqual(
    [1, 2, 4].map((n) => ({ texts: ['回答 ' + n], target_lang: 'en' })),
  )
  expect(posts.filter((c) => c.path !== '/courses/vision/generate/translate').map((c) => c.path)).toEqual(
    Array(4).fill('/courses/vision/generate/ask/stream'),
  )
})
