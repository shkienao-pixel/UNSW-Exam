import { answer, bilingual, studyCard, translated } from './bilingual.mjs'
// Fictional, in-memory examples for localhost. No accounts, course files or provider keys.
export const days = (n) => new Date(Date.now() + n * 86400000).toISOString()
export const stamp = days(-5)
// Use a fixed 09:00 Sydney start in the fictional schedule, even when DST changes.
export function examTime(until) {
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const target = format.format(new Date(days(until)))
  const utc = new Date(target + 'T09:00:00Z')
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Australia/Sydney',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(utc),
  )
  return new Date(utc.getTime() - (hour - 9) * 3600000).toISOString()
}
const card = (front, back) => ({ type: 'vocab', front, back })
const choice = (question, options, answer, explanation) => ({
  type: 'mcq',
  question,
  options,
  answer,
  explanation,
})
const syllabus = [
  [
    'vision',
    'COMP9517',
    '计算机视觉',
    6,
    '图像滤波与边缘检测',
    '如何保留物体轮廓，同时过滤图像里的噪声？',
    [
      card(
        '为什么要在边缘检测前先做高斯平滑？',
        '求导会放大噪声。先用高斯核平滑，再计算亮度梯度，可以减少假边缘。',
      ),
      choice(
        'Which filter works best on salt-and-pepper noise?',
        ['Mean', 'Median', 'Sobel', 'Laplacian'],
        'B',
        '中值滤波用邻域中位数替换中心像素，对孤立的极端值不敏感。',
      ),
      card(
        'Sobel 算子计算的是什么？',
        '它近似计算图像在横、纵两个方向上的一阶偏导数。梯度幅值反映边缘强度。',
      ),
      choice(
        '灰度图像中，一条垂直边缘的灰度主要在哪个方向变化？',
        ['水平方向', '垂直方向', '两个方向相同', '没有变化'],
        'A',
        '沿水平方向穿过垂直边缘时，灰度变化最大。',
      ),
      card('边缘方向和梯度方向有什么关系？', '梯度方向垂直于局部边缘的切线方向。'),
    ],
    'G = \\sqrt{G_x^2 + G_y^2}',
    'Sobel',
    '用一对卷积核估计局部的水平和垂直梯度。',
  ],
  [
    'ml',
    'COMP9417',
    'Machine Learning and Data Mining',
    11,
    '训练误差与泛化',
    '模型在训练集表现很好，为什么验证集成绩却下降了？',
    [
      card(
        '过拟合最常见的信号是什么？',
        '训练误差继续下降，验证误差反而上升。模型开始拟合训练数据中的噪声。',
      ),
      choice(
        'Which method helps estimate generalization performance?',
        ['Training loss only', 'Cross-validation', 'Larger batches', 'Extra epochs'],
        'B',
        '交叉验证轮换训练集和验证集，有助于减少单次数据划分造成的偏差。',
      ),
      card('L2 正则化如何影响大权重？', '损失函数增加权重平方和的惩罚项，较大的权重需要付出更高的代价。'),
      choice(
        '应当使用哪一组数据调节超参数？',
        ['验证集', '测试集', '未标注数据', '无须数据'],
        'A',
        '测试集应留作最终评估。',
      ),
    ],
    'J(w) = L(w) + \\lambda \\|w\\|_2^2',
    'Cross-validation',
    '在不同的数据划分下重复训练与评估。',
  ],
  [
    'alg',
    'COMP9024',
    'Data Structures and Algorithms',
    15,
    '图搜索与最短路径',
    '在无权图中，如何找到边数最少的一条路径？',
    [
      card(
        '广度优先搜索为什么能找到无权图的最短路径？',
        '队列按起点的距离逐层访问顶点。一个顶点首次被发现时，路径包含的边数最少。',
      ),
      choice(
        'Which data structure supports breadth-first search?',
        ['Stack', 'Queue', 'Heap', 'BST'],
        'B',
        '先进先出的队列保证按层访问。',
      ),
      card('如何防止图的搜索陷入环？', '将顶点加入待访问的队列时，立刻标记它已被发现。'),
      choice(
        '邻接表中 BFS 的时间复杂度是多少？',
        ['O(V+E)', 'O(VE)', 'O(1)', 'O(E²)'],
        'A',
        '每个顶点入队一次，每条边被检查常数次。',
      ),
    ],
    'T = O(|V| + |E|)',
    'BFS',
    '以起点为第零层，用队列逐层扩展未访问的顶点。',
  ],
  [
    'db',
    'COMP9311',
    'Database Systems',
    19,
    '索引与查询计划',
    '数据库什么时候会选择顺序扫描？',
    [
      card('索引为什么能加快精确查询？', '索引按键组织记录的位置，减少定位目标行需要访问的数据页。'),
      choice(
        'Which index supports ordered range scans?',
        ['Hash only', 'B+ tree', 'Bitmap only', 'None'],
        'B',
        'B+ 树的叶子按键值顺序组织，可以从范围下界开始顺序读取。',
      ),
      card('创建索引有什么代价？', '需要额外的存储空间，插入、更新和删除也要维护它。'),
      choice(
        'Which property keeps a transaction all-or-nothing?',
        ['Atomicity', 'Durability', 'Isolation', 'Ordering'],
        'A',
        '原子性保证事务内的更改一起生效或一起撤销。',
      ),
    ],
    'h \\approx \\log_b n',
    'Index',
    '面向常用查询条件建立的数据结构。',
  ],
]

export function courseExample(row, base) {
  const [id, code, name, until, title, overview, rawCards, formula, term, definition] = row
  const cards = rawCards.map(studyCard)
  const offset =
    Math.max(
      0,
      syllabus.findIndex((c) => c[0] === id),
    ) * 10
  const info = { id, code, name, exam_date: examTime(until), created_at: stamp, updated_at: stamp }
  const address = base + '/__preview/material/' + id
  const files = [
    ['01 · ' + title, 'lecture'],
    ['02 · ' + term + ' Lab', 'tutorial'],
    ['Revision Notes', 'revision'],
    ['Final Practice Paper', 'past_exam'],
    ['课后练习与思考', 'assignment'],
  ].map(([label, doc_type], i) => ({
    id: offset + i + 1,
    course_id: id,
    file_name: label + '.pdf',
    file_hash: 'sample-' + id + i,
    file_type: 'pdf',
    doc_type,
    week: i + 1,
    storage_url: address + '/' + (offset + i + 1),
    uploaded_by: i === 0 ? 'student' : null,
    created_at: days(-i - 1),
    status: i === 4 ? 'pending' : 'approved',
    is_locked: i === 2,
    extraction_status: i === 3 ? 'done' : null,
  }))
  const questions = cards
    .filter((q) => q.type === 'mcq')
    .map((q, i) => ({
      id: (syllabus.findIndex((c) => c[0] === id) + 1) * 100 + i + 1,
      course_id: id,
      artifact_id: offset + 4,
      source_type: 'past_exam',
      question_type: 'mcq',
      question_text: q.question,
      options: q.options,
      correct_answer: q.answer,
      explanation: q.explanation,
      question_index: i + 1,
      created_at: stamp,
    }))
  questions.push({
    ...questions[0],
    id: questions[0].id + 2,
    question_index: 3,
    question_type: 'short_answer',
    question_text: cards[0].front,
    options: null,
    correct_answer: cards[0].back,
    explanation: bilingual(definition),
  })
  const titleEn = translated(title, 'en')
  const overviewEn = translated(overview, 'en')
  const termZh = id === 'alg' ? '广度优先搜索' : id === 'vision' ? '索贝尔算子' : translated(term, 'zh')
  const summary = {
    format: 'summary_v1',
    title,
    title_en: titleEn,
    title_zh: title,
    overview,
    overview_en: overviewEn,
    overview_zh: overview,
    sections: [
      {
        heading: rawCards[0].front,
        heading_en: cards[0].front,
        heading_zh: rawCards[0].front,
        content: rawCards[0].back,
        content_en: translated(rawCards[0].back, 'en'),
        content_zh: rawCards[0].back,
        exam_weight: 'high',
        key_terms: [
          {
            term,
            term_en: term,
            term_zh: termZh,
            definition,
            definition_en: translated(definition, 'en'),
            definition_zh: definition,
          },
        ],
        formulas: [formula],
        exam_tips: [rawCards[1].explanation],
        exam_tips_en: [translated(rawCards[1].explanation, 'en')],
        exam_tips_zh: [rawCards[1].explanation],
      },
      {
        heading: rawCards[2].front,
        heading_en: cards[2].front,
        heading_zh: rawCards[2].front,
        content: rawCards[2].back,
        content_en: translated(rawCards[2].back, 'en'),
        content_zh: rawCards[2].back,
        exam_weight: 'medium',
      },
      {
        heading: '练习要点',
        heading_en: 'Practice tips',
        heading_zh: '练习要点',
        content: rawCards[3].explanation,
        content_en: translated(rawCards[3].explanation, 'en'),
        content_zh: rawCards[3].explanation,
        exam_weight: 'high',
      },
    ],
    quick_recap: definition,
    quick_recap_en: translated(definition, 'en'),
    quick_recap_zh: definition,
    likely_exam_questions: [rawCards[2].front, rawCards[3].question],
    likely_exam_questions_zh: [rawCards[2].front, translated(rawCards[3].question, 'zh')],
    likely_exam_questions_en: [cards[2].front, cards[3].question],
  }
  const outline = {
    weeks: [
      {
        week: 1,
        title,
        title_en: titleEn,
        title_zh: title,
        nodes: [
          {
            id: 'first',
            title: term,
            title_en: term,
            title_zh: termZh,
            children: [
              { id: 'concept', title: rawCards[0].front },
              { id: 'second', title: rawCards[2].front },
            ],
          },
        ],
      },
      {
        week: 2,
        title: '应用与例题',
        title_en: 'Applications and worked examples',
        title_zh: '应用与例题',
        nodes: [
          { id: 'third', title: rawCards[3].question },
          { id: 'review', title: '综合复习' },
        ],
      },
    ],
  }
  const quiz = cards.filter((q) => q.type === 'mcq')
  const outputs = ['flashcards', 'quiz'].map((output_type, i) => ({
    id: 10 + i,
    course_id: id,
    scope: 'all',
    status: 'done',
    output_type,
    created_at: days(-i - 1),
    model_used: '示例',
    content: JSON.stringify(i ? { questions: quiz, sources: [] } : cards),
  }))
  const lesson = {
    id: 'lesson-' + id,
    course_id: id,
    title,
    created_at: stamp,
    artifact_ids: [offset + 1],
    scenes: [
      {
        id: 'start',
        order: 1,
        type: 'slide',
        title: '核心概念',
        content: {
          heading: title,
          subheading: overview,
          bullets: [rawCards[0].back, definition],
          explanation: cards[2].back,
        },
      },
      {
        id: 'focus',
        order: 2,
        type: 'slide',
        title: '应用',
        content: {
          heading: cards[2].front,
          subheading: term,
          bullets: [rawCards[2].back, rawCards[1].explanation],
          explanation: cards[3].explanation,
        },
      },
      {
        id: 'exercise',
        order: 3,
        type: 'quiz',
        title: '随堂练习',
        content: {
          questions: quiz.map((q, i) => ({
            id: String(i + 1),
            type: 'single',
            question: q.question,
            options: q.options.map((label, n) => ({ label, value: 'ABCD'[n] })),
            answer: [q.answer],
            analysis: q.explanation,
          })),
        },
      },
    ],
  }
  return {
    info,
    files,
    outputs,
    questions,
    cards,
    summary,
    outline,
    lesson,
    until,
    settings: { course_id: id, exam_at: info.exam_date, review_start_at: stamp },
    progress: [],
    mocks: [],
    mockQuestions: new Map(),
    done: new Map(),
    favorites: new Set(),
    access: new Set(id === 'vision' ? ['summary', 'outline'] : ['summary']),
    paperAccess: id === 'vision',
    scopes: [
      {
        id: 7,
        course_id: id,
        name: '期中复习',
        artifact_ids: [offset + 1, offset + 2],
        is_default: false,
        created_at: stamp,
        updated_at: stamp,
      },
    ],
    published: { summary: 'published', outline: 'published' },
    lessons: [lesson],
    answers: new Map(),
    reply: answer(
      ...['en', 'zh'].map((lang) =>
        [
          '**' + term + '**',
          translated(definition, lang),
          translated(rawCards[0].back, lang),
          '$$' + formula + '$$',
          translated(rawCards[1].explanation, lang),
          lang === 'en' ? '*Sample response from this course.*' : '*本地预览使用课程示例回答。*',
        ].join('\n\n'),
      ),
    ),
  }
}
export function planFor(c, timeZone = 'UTC', now = new Date()) {
  // Match planner_service.calendar_dates. A timetable may start a day earlier overseas.
  const calendar = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  const today = calendar.format(now)
  const start = Date.parse(today + 'T00:00:00Z')
  const exam = c.info.exam_date
  const dateOnly = exam && /^\d{4}-\d{2}-\d{2}$/.test(exam)
  const target = !exam ? null : dateOnly ? exam : calendar.format(new Date(exam))
  const localDay = (offset) => new Date(start + offset * 86400000).toISOString().slice(0, 10)
  const remaining = target ? Math.max(1, (Date.parse(target + 'T00:00:00Z') - start) / 86400000) : 0
  const tasks = [
    c.summary.title,
    c.summary.sections[1].heading,
    c.summary.sections[0].heading,
    c.cards[3].question,
    '综合题与错题回顾',
  ]
  const completed = { knowledge_points: [], papers: [] }
  const days = Array.from({ length: remaining }, (_, i) => ({
    day_number: i + 1,
    date: localDay(i),
    is_today: i === 0,
    is_past: false,
    knowledge_points: [],
    papers: [],
  }))
  // Keep today's checked items in place. Redistribute the unfinished tasks at midnight.
  function distribute(kind, items) {
    const scheduled = []
    for (const item of items) {
      const stamp = c.done.get(item.id)
      const destination =
        stamp && (!remaining || calendar.format(new Date(stamp)) !== today) ? completed[kind] : scheduled
      destination.push({ ...item, done: !!stamp })
    }
    if (!remaining) return
    const average = Math.floor(scheduled.length / remaining)
    const extra = scheduled.length % remaining
    let position = 0
    for (const [i, day] of days.entries()) {
      const end = position + average + Number(i < extra)
      day[kind] = scheduled.slice(position, end)
      position = end
    }
  }
  distribute(
    'knowledge_points',
    tasks.map((title, i) => ({ id: 'k' + i, title, topic: i === 4 ? '' : i >= 2 ? 'Week 2' : 'Week 1' })),
  )
  distribute('papers', [
    { id: 'p0', title: '期末真题练习' },
    { id: 'p4', title: '模拟考试' },
  ])
  return {
    blueprint_exists: true,
    completed,
    today,
    total_days: days.length,
    exam_date: target,
    remaining_days: remaining,
    stats: {
      total_kp: tasks.length,
      total_paper: 2,
      done_kp: [...c.done.keys()].filter((i) => i.startsWith('k')).length,
      done_paper: [...c.done.keys()].filter((i) => i.startsWith('p')).length,
    },
    days,
  }
}

export function createDemo(origin) {
  const all = syllabus.map((row) => courseExample(row, origin))
  const primary = all[0]
  const student = { id: 'student', email: 'study@example.test', email_confirmed: true, created_at: stamp }
  const now = days(0)
  const wallet = [
    ['gen_ask', -20, 'AI 问答'],
    ['gen_flashcards', -100, '闪卡'],
    ['enroll_course', -100, 'COMP9517'],
    ['purchase', 3000, '示例订单'],
  ].map(([type, amount, note], i) => ({ id: 'credit-' + i, type, amount, note, created_at: days(-i) }))
  return {
    origin,
    images: new Map(),
    all,
    student,
    fileId: 100,
    questionId: Math.max(...all.flatMap((c) => c.questions.map((q) => q.id))),
    readerBalance: 210,
    enrolled: ['vision', 'ml'],
    users: [student, { ...student, id: 'reader', email: 'reader@example.test', email_confirmed: false }],
    trades: wallet,
    mistakes: [
      {
        ...primary.questions[0],
        question_id: primary.questions[0].id,
        user_answer: 'A',
        is_correct: false,
        mistake_status: 'active',
      },
    ],
    missedCards: [
      {
        id: 1,
        course_id: 'vision',
        card_front: primary.cards[0].front,
        card_back: primary.cards[0].back,
        card_type: 'vocab',
        mistake_status: 'active',
        created_at: stamp,
        output_id: 10,
        card_index: 0,
      },
    ],
    jobs: new Map(),
    receipts: new Map(),
    notes: new Map(),
    invites: [{ id: 'one', code: 'STUDY', note: '预览示例', max_uses: 10, use_count: 3, created_at: stamp }],
    feedback: [
      {
        id: 'f1',
        user_id: 'student',
        status: 'pending',
        content: '希望复习时能直接跳到今天要做的题。',
        page_url: '/dashboard',
        created_at: stamp,
      },
    ],
    keys: [
      {
        id: 1,
        provider: 'openai',
        label: '示例模型 · 未连接',
        is_active: false,
        created_at: stamp,
        updated_at: stamp,
      },
    ],
    orders: [
      {
        id: 'order-1',
        status: 'pending',
        user_id: 'student',
        credits_amount: 1000,
        price_cents: 990,
        user_email: student.email,
        currency: 'aud',
        created_at: now,
      },
    ],
    balance() {
      return this.trades.reduce((sum, r) => sum + r.amount, 0)
    },
    record(amount, type, note = null, ref_id = null) {
      this.trades.unshift({
        id: 'sim-' + this.trades.length,
        type,
        amount,
        note,
        ref_id,
        created_at: days(0),
      })
    },
  }
}
