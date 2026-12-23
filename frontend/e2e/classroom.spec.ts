import { capture, expect, fixtures, test } from './fixture'
const path = '/courses/vision?view=classroom'
const lesson = {
  id: 'room1',
  title: '从像素到图像',
  scenes: [
    {
      order: 1,
      id: 'intro',
      type: 'slide',
      title: '数字图像',
      content: {
        heading: '像素与分辨率',
        subheading: '图像的基本组成',
        bullets: ['像素是数字图像的基本单元。', '分辨率描述图像横向和纵向的像素数量。'],
        explanation: '灰度图像可以表示为一个二维矩阵。',
      },
    },
    {
      order: 2,
      id: 'check',
      type: 'quiz',
      title: '阶段练习',
      content: {
        questions: [
          {
            id: '1',
            type: 'single',
            question: '下列哪个是灰度图的维度？',
            options: [
              { label: '三维', value: 'A' },
              { label: '二维', value: 'B' },
            ],
            answer: ['B'],
            analysis: '每个像素只记录一个灰度值。',
          },
        ],
      },
    },
    {
      order: 3,
      id: 'demo',
      type: 'interactive',
      title: '交互演示',
      content: { html: '<button onclick="this.textContent=42">Start</button>' },
    },
  ],
}
test('classroom jobs resume without another purchase and quiz answers survive scene changes', async ({
  page,
}) => {
  let ready = false
  const calls = await fixtures(page, {
    override: (route, { path }) => {
      const json = (json: unknown) => route.fulfill({ json })
      if (path === '/classroom/list/vision')
        return json(ready ? [{ ...lesson, created_at: new Date().toISOString() }] : [])
      if (path === '/classroom/generate') return json({ job_id: 'job1' })
      if (path === '/classroom/jobs/job1')
        return json(
          ready
            ? { status: 'succeeded', progress: 100, classroom_id: 'room1' }
            : { status: 'running', progress: 25, message: '整理课程内容' },
        )
      if (path === '/classroom/room1') return json(lesson)
    },
  })
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto(path)
  await page.getByRole('checkbox', { name: /Week-01/ }).click()
  await page.getByRole('button', { name: /生成课堂 · 300/ }).click()
  await btn('确认生成').click()
  await expect(page.getByText(/整理课程内容/)).toBeVisible()
  ready = true
  await page.reload()
  await expect(page.getByText('像素与分辨率')).toBeVisible()
  await capture(page, 'classroom')
  await btn('下一节').click()
  await page.locator('.choices').getByText('二维', { exact: true }).click()
  await btn('核对答案').click()
  await expect(page.getByText('答对 1 / 1')).toBeVisible()
  await btn('下一节').click()
  const frame = page.frameLocator('.lesson-interactive')
  await expect(page.locator('.lesson-interactive')).toHaveAttribute('sandbox', 'allow-scripts')
  await frame.getByRole('button', { name: 'Start' }).click()
  await expect(frame.getByText('42')).toBeVisible()
  await btn('上一节').click()
  await expect(page.getByText('答对 1 / 1')).toBeVisible()
  await btn('重做').click()
  await expect(btn('核对答案')).toBeDisabled()
  const generated = calls.filter((c) => c.path === '/classroom/generate')
  expect(generated.map((c) => c.body)).toEqual([{ course_id: 'vision', artifact_ids: [1] }])
})
test('whiteboard keeps ink across closes and provides reversible clear and PNG export', async ({ page }) => {
  await fixtures(page, {
    override: (route, { path }) => {
      if (path === '/classroom/list/vision')
        return route.fulfill({ json: [{ ...lesson, created_at: new Date().toISOString() }] })
      if (path === '/classroom/room1') return route.fulfill({ json: lesson })
    },
  })
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto(path)
  await page.getByRole('button', { name: /从像素/ }).click()
  await btn('白板').click()
  await btn('蓝色').click()
  const canvas = page.locator('dialog canvas')
  const box = (await canvas.boundingBox())!
  const pixel = () =>
    canvas.evaluate((el) =>
      Array.from((el as HTMLCanvasElement).getContext('2d')!.getImageData(800, 525, 1, 1).data),
    )
  const white = [255, 255, 255, 255]
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 10 })
  await page.mouse.up()
  await expect.poll(pixel).not.toEqual(white)
  await btn('清空').click()
  await expect.poll(pixel).toEqual(white)
  await btn('撤销').click()
  await expect.poll(pixel).not.toEqual(white)
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await btn('白板').click()
  await expect.poll(pixel).not.toEqual(white)
  const download = page.waitForEvent('download')
  await btn('保存图片').click()
  expect((await download).suggestedFilename()).toMatch(/whiteboard.png/)
})
