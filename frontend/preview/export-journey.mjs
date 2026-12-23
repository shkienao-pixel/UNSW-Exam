/** Export only verified synthetic journey screenshots. Never traverse a user's documents. */
import { readFile, writeFile, stat } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import sharp from 'sharp'

const target = process.argv[2]
if (!target || extname(target).toLowerCase() !== '.html') throw Error('Specify a new .html file.')
const source = new URL('../../.work/journey/', import.meta.url)
const read = async (url) => (await readFile(url)).toString('base64')
const profiles = [
  ['desktop', '电脑', '中文', '上海', 1440, 960, 'Chromium', '浅色'],
  ['phone', '手机', '中文', '洛杉矶', 390, 844, 'WebKit', '深色'],
  ['small', '小屏', 'English', '悉尼', 320, 710, 'Chromium', '浅色'],
  ['tablet', '平板', 'English', '纽约', 820, 1024, 'WebKit', '深色'],
]
const stages = [
  [
    '01-home',
    '先看今天该复习什么',
    '首页显示最近一场考试和待复习题数。我从这里进资料库，先找第二周的实验讲义。',
  ],
  [
    '01b-exams',
    '核对两地开考时间',
    '把两门课放到同一张考试表里。切到洛杉矶手机可以看到，悉尼早上的考试在当地是前一天下午。',
  ],
  [
    '02-library',
    '搜课号和周次',
    '输入 COMP 9517 Week 2，只剩下第二周的 Sobel 实验。进入课程再返回，检索条件和列表都保留。',
  ],
  [
    '03-lab',
    '读实验讲义',
    '打开双语 PDF，翻到第 2 页看梯度的方向。放大示意图后点百分比恢复大小。收起笔记、关闭讲义再打开，仍回到第 2 页。',
  ],
  [
    '03b-notes',
    '边读边记',
    '我先写英文，再用中文补一句。笔记直接存进 COMP9517。电脑左右对照，窄屏切换阅读与笔记。',
  ],
  [
    '04-tutor',
    '只问这份资料',
    '问 Sobel 梯度的方向，回答同时给出英文和中文，唯一引用是第二周的实验讲义。样例问答使用 20 积分。',
  ],
  [
    '05-source',
    '从回答接着出题',
    '确认页列出原文件、练习方式和费用。我先点取消，回答还在，积分没变。第二次确认才生成练习。',
  ],
  [
    '06-practice',
    '答错一次，再练一次',
    '故意把垂直边缘的梯度方向选成垂直。答案和错题记录在刷新后还在。只重练这道题，改选水平方向后标记为已掌握。',
  ],
  [
    '07-recall',
    '先用英文作答',
    '我用自己的话解释为什么先平滑再求导。翻面后，试答和英中参考答案并排或上下对照。',
  ],
  [
    '08-weak',
    '只重练薄弱的三张',
    '一张选错、一张没记住、一张跳过。只练这三张，练到第二张刷新，仍从第二张接着做。',
  ],
  [
    '09-plan',
    '按当天计划找资料',
    '开启中英对照，从任务打开对应周次的资料。回来后继续勾选今日任务，切到真题练习。',
  ],
  [
    '10-check',
    '交卷前查漏',
    '我标记第 2 题，留空第 3 题。确认页能分别跳回，补写英文简答后再检查标记题，之前的输入都还在。',
  ],
  [
    '11-graded',
    '分开看错题和简答',
    '这份卷子一题答对、一题答错、一题待复核。点分数只看答错的题，英文简答保留原文供自评。',
  ],
  ['12-retry', '从首页重练错题', '直接进入两题复习。每题先作答，再展开中英解释。两题答对后返回原课计划。'],
  [
    '13-finish',
    '核对今日进度',
    '两项任务都由我手动确认完成。刷新计划仍显示 2 / 2，待复习错题为零，中英对照保持开启。',
  ],
  [
    '14-home-done',
    '回首页确认结果',
    '首页同步显示 COMP9517 今日完成 2 / 2，已清空的错题入口自动消失。第一门课共用 170 样例积分。',
  ],
  [
    '15-second-notes',
    '换课解锁复习资料',
    '我用同一账号搜索 COMP9417 Revision。解锁后直接打开讲义，写下交叉验证的笔记。这里没有上一门课的内容。',
  ],
  [
    '16-resume',
    '中断模拟考再续答',
    '选第一项，标记并收藏，然后刷新页面。点继续作答，选项、标记和收藏都在，没有重新生成试卷。',
  ],
  [
    '17-ml-retry',
    '复习模拟卷错题',
    '交卷后按模拟题筛选，只练刚才答错的题，改选交叉验证。最后回到第一门课确认两本笔记没有混在一起。',
  ],
]
const images = {}
for (const [view, , , , width, height] of profiles) {
  images[view] = []
  for (const [key] of stages) {
    const file = new URL(key + '-' + view + '.webp', source)
    const image = await readFile(file)
    const info = await sharp(image).metadata()
    if (info.width !== width || info.height !== height || info.format !== 'webp')
      throw Error('Unexpected screenshot ' + file.pathname)
    images[view].push('data:image/webp;base64,' + image.toString('base64'))
  }
}
const template = await readFile(new URL('./journey-report.html', import.meta.url), 'utf8')
const icon = await read(new URL('../public/mark.svg', import.meta.url))
const data = JSON.stringify({ profiles, stages, images }).replaceAll('<', '\\u003c')
const last = await stat(new URL('17-ml-retry-tablet.webp', source))
const day = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeZone: 'UTC' }).format(last.mtime)
const result = template
  .replace('EM_DATE', day)
  .replaceAll('EM_LOGO', 'data:image/svg+xml;base64,' + icon)
  .replace('EM_DATA', () => data)
await writeFile(resolve(target), result, { flag: 'wx' })
console.log(
  'Journey report ·',
  profiles.length * stages.length,
  'screens ·',
  Buffer.byteLength(result),
  'bytes',
)
