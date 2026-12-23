import { pick } from '../e2e/pick.ts'
// The examples run only on a private in-memory server started by inspect.mjs.
const course = '/courses/vision?view='
const button = (page, name) => page.getByRole('button', { name, exact: true })
async function example(page, kind) {
  if (kind === 'switch') {
    const menu = button(page, '打开菜单')
    if (await menu.isVisible()) await menu.click()
    const picker = page.getByRole('combobox', { name: '切换课程' })
    if (!(await picker.isVisible()) && !(await menu.isVisible())) await button(page, '切换侧栏').click()
    await picker.click()
    await page.getByRole('option').first().waitFor()
  } else if (kind === 'history') {
    await page.getByRole('combobox', { name: '历史记录' }).click()
    await page.getByRole('dialog', { name: '闪卡记录' }).waitFor()
  } else if (['recall', 'bilingual', 'review'].includes(kind)) {
    await button(page, '英文试答').click()
    const draft = page.getByRole('textbox', { name: '英文试答' })
    await draft.fill('Smoothing reduces noise so the detector finds fewer false edges.')
    if (kind !== 'recall') {
      await button(page, '查看答案').click()
      await page.locator('.deck-answer .parallel-zh .parallel-body').waitFor()
      if (kind === 'review') {
        await button(page, '转到 AI 润色').click()
        await page.locator('.review-sheet').waitFor()
      }
    }
  } else if (['outline', 'planner', 'lesson'].includes(kind)) {
    await button(page, '中英对照').click()
    await page.locator('.reading-line[lang]').first().waitFor()
    await page.locator('.reading-line[aria-busy=true]').first().waitFor({ state: 'hidden' })
  } else if (kind === 'support') {
    await button(page, '显示中文翻译').first().click()
    await page.locator('.parallel-question').first().waitFor()
    await page.locator('.parallel-question').first().scrollIntoViewIfNeeded()
  } else if (kind === 'graded') {
    await button(page, '开始作答').first().click()
    await page.getByText('Median', { exact: true }).first().click()
    await page
      .getByRole('button', { name: /交卷批改/ })
      .last()
      .click()
    await button(page, '确认交卷').click()
    const first = page.locator('.review-notes').first()
    await first.locator('.parallel-choice .parallel-zh .parallel-body').waitFor()
    await first.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  } else if (kind === 'resume') {
    await page.locator('.term-front').click()
    await button(page, '记住了').click()
    await page.getByText('Median', { exact: true }).waitFor()
    await page.locator('.study-path a[href="/dashboard"]').click()
    await page.locator('.can-resume').waitFor()
  } else if (kind === 'groups') {
    await button(page, '资料分组').click()
    await page.getByRole('dialog').getByText('期中复习', { exact: true }).waitFor()
  } else if (kind === 'exam') {
    await button(page, '开始作答').first().click()
    await page
      .getByText(/Which filter works best/)
      .first()
      .waitFor()
  } else if (kind === 'ask') {
    await button(page, 'AI 问答').click()
    await page.getByRole('button', { name: /^问答资料范围/ }).click()
    await page
      .getByRole('dialog', { name: '问答资料范围' })
      .getByRole('button', { name: /期中复习/ })
      .click()
    await page.getByLabel('输入问题').fill('为什么做边缘检测之前，要先平滑图像？')
    await button(page, '发送').click()
    await page.locator('.ask-sources').waitFor()
  } else if (kind === 'notes') {
    await button(page, '笔记').click()
    const editor = page.locator('.bn-editor[contenteditable=true]')
    await editor.click()
    await page.keyboard.insertText('图像处理 · 复习笔记')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('先平滑，再求导。噪声也会产生很强的局部梯度。')
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('判断边缘方向时，区分轮廓线和梯度方向。')
    await editor.blur()
    await page.locator('.note-state.saved').waitFor()
  } else if (kind === 'spend') {
    await page.getByRole('button', { name: /生成新一组/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('指定资料', { exact: true }).click()
    await pick(dialog.getByLabel('从分组选择'), '7')
    await dialog.getByRole('checkbox').first().waitFor()
  }
}
const sections = [
  '课程管理',
  '资料审核',
  '课程内容',
  '用户管理',
  '邀请码',
  '用户反馈',
  '充值订单',
  'API 密钥',
]
async function enterAdmin(page, name) {
  await page.locator('form input[type=password]').fill('demo')
  await button(page, '验证并进入').click()
  await button(page, '退出管理').waitFor()
  if (name !== sections[0]) {
    if (page.viewportSize().width <= 900)
      await pick(page.getByRole('combobox', { name: '管理模块' }), { label: name })
    else await button(page, name).click()
  }
  await page.getByRole('heading', { name, exact: true }).waitFor()
}

const student = [
  ['dashboard', '我的课程', '/dashboard', '对照课号和中英文课程名，查看下次考试、下载日历和进入学习。'],
  ['switch', '切换课程', course + 'flashcards', '按课号和中英文名称在已选课程间切换，保留正在使用的模块。'],
  ['library', '资料库', '/library', '跨课程查找讲义、实验材料和历年试卷，按周次或解锁状态筛选。'],
  ['resources', '课程资料库', course + 'resources', '按资料类型查找文件，查看审核和解锁状态。'],
  ['groups', '资料分组', course + 'resources', '为不同复习阶段保存文件组合，调整分组不会删除原件。'],
  ['flashcards', '闪卡自测', course + 'flashcards', '先回想，再翻面。忘记的卡片可以进入错题本。'],
  ['history', '卡组历史', course + 'flashcards', '查看首题、张数和日期，选择上次刷过的卡组。'],
  ['recall', '英文试答', course + 'flashcards', '先用英文写下理由。卡片内的草稿换卡时清除。'],
  ['bilingual', '双语答案', course + 'flashcards', '用英文组织答题，再对照中文检查要点。'],
  [
    'review',
    '润色试答',
    course + 'flashcards',
    '带着原题和试答进入同一门课的问答，核对英文表达和积分，确认后再发送。',
  ],
  ['resume', '继续学习', course + 'flashcards', '回到正在学习的卡片，核对悉尼与本地考试时间。'],
  ['spend', '指定资料生成', course + 'flashcards', '提交前核对所选资料及本次积分用量。'],
  ['papers', '试卷选择', course + 'quiz', '在历年真题、模拟考和随堂练习之间切换。'],
  ['exam', '试卷作答', course + 'quiz', '按题作答、标记不确定的题，交卷前检查遗漏。'],
  ['practice', '随堂练习', course + 'quiz&mode=practice', '选择后直接核对中英双语答案与解析。'],
  ['support', '题干翻译', course + 'quiz&mode=practice', '需要时展开中文题干，保留原题和选项编号。'],
  ['graded', '批改与讲解', course + 'quiz', '交卷后核对双语参考答案、批改意见和解析。'],
  ['mistakes', '全部错题', '/mistakes', '汇总不同课程的错题，重做后更新掌握情况。'],
  ['planner', '考试计划', course + 'planner', '按本地日期复习，核对悉尼和本地开考时刻，逐项勾选双语任务。'],
  ['summary', '知识摘要', course + 'course-summary', '按章节对照英文和中文，查阅术语、公式和答题提示。'],
  [
    'outline',
    '复习大纲',
    course + 'course-summary&mode=outline',
    '查看知识点、复习优先级和本次要完成的内容。',
  ],
  ['classroom', '互动课堂', course + 'classroom', '从已有课堂继续学习，或从指定资料生成新课堂。'],
  ['lesson', '课堂播放', '/classroom/lesson-vision', '切换章节、对照双语要点和解析，随时展开白板做推导。'],
  ['ask', 'AI 问答', course + 'flashcards', '在侧窗选取课程资料，查看回答引用的文件。'],
  ['notes', '随手笔记', course + 'course-summary', '在阅读过程中记录要点，按课程和页码保存。'],
  ['credits', '积分中心', '/credits', '查看余额、每项功能的价格和历史明细。'],
]
const publicPages = [
  ['landing', '首页', '/', '首页可直接试用闪卡，并从示例课程开始。'],
  ['login', '登录', '/login', '保留目标页面，登录后继续之前的学习。'],
  ['register', '注册', '/register', '通过邀请码和邮箱验证码完成注册。'],
  ['guest', '访客体验', '/dashboard', '用只读示例熟悉课程和闪卡。'],
]
const admin = [
  ['courses', '查看课程列表，创建和维护课程。'],
  ['materials', '查看待审核文件、分类和解析状态。'],
  ['publishing', '编辑、预览和发布知识摘要与大纲。'],
  ['users', '查找账号并查看用户积分。'],
  ['invites', '管理邀请码、使用次数与有效期限。'],
  ['feedback', '查看反馈和处理状态，采纳建议时记录奖励。'],
  ['orders', '按订单核对支付与积分入账情况。'],
  ['keys', '管理模型服务配置。预览中禁止提交真实密钥。'],
]

export const screens = [
  ...publicPages.map(([id, title, path, note]) => ({
    id,
    title,
    path,
    note,
    group: '开始使用',
    role: id === 'guest' ? 'guest' : null,
  })),
  ...student.map(([id, title, path, note]) => ({
    id,
    title,
    path,
    note,
    group: '学习空间',
    role: 'student',
    prepare: (page) => example(page, id),
  })),
  ...admin.map(([id, note], i) => ({
    id: 'admin-' + id,
    title: sections[i],
    note,
    path: '/admin',
    group: '管理后台',
    role: null,
    prepare: (page) => enterAdmin(page, sections[i]),
  })),
]
