import { translated } from './bilingual.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo, planFor } from './data.mjs'
import { handle } from './api.mjs'

function session() {
  const state = createDemo('http://127.0.0.1')
  function call(path, params = {}) {
    return handle(state, {
      path,
      parts: path.split('/'),
      method: 'GET',
      body: {},
      query: {},
      token: 'Bearer preview-student',
      ...params,
    })
  }
  return { call, balance: () => call('credits/balance').balance }
}
test('local preview has no payment, credential or model backends', () => {
  const { call } = session()
  const bad = (r) => r instanceof Response && r.status === 400
  assert.throws(() => call('credits/checkout', { method: 'POST' }), bad)
  assert.throws(
    () => call('admin/api-keys', { method: 'POST', adminKey: 'demo', body: { provider: 'example' } }),
    bad,
  )
  assert.throws(
    () => call('admin/users', { adminKey: 'other' }),
    (r) => r.status === 403,
  )
  assert.throws(
    () => call('enrollments', { method: 'POST', token: 'Bearer preview-guest' }),
    (r) => r.status === 403,
  )
  assert.equal(call('auth/guest-token').access_token, 'preview-guest')
})
test('all four local job examples and paper grading reuse receipts', () => {
  const { call, balance } = session()
  const start = balance()
  for (const path of [
    'courses/vision/generate/flashcards',
    'courses/vision/generate/quiz',
    'courses/vision/exam/mock/generate',
    'classroom/generate',
  ]) {
    const options = { method: 'POST', key: path.replaceAll('/', '-'), body: { course_id: 'vision' } }
    const receipt = call(path, options)
    assert.deepEqual(call(path, options), receipt)
    assert.deepEqual(call('courses/vision/job-requests/' + options.key), receipt)
    const job = call(
      (path === 'classroom/generate' ? 'classroom/jobs/' : 'courses/vision/jobs/') + receipt.job_id,
    )
    assert.match(job.status, /^(done|succeeded)$/)
  }
  const options = {
    method: 'POST',
    key: 'attempt',
    body: { answers: [{ question_id: 101, user_answer: 'B' }] },
  }
  assert.equal(call('courses/vision/exam/submit', options).results[0].is_correct, true)
  assert.deepEqual(
    call('courses/vision/exam/submit', options),
    call('courses/vision/exam/submissions/attempt'),
  )
  assert.equal(balance(), start - 650)
})
test('approval makes a sample upload visible and awards it once', () => {
  const { call, balance } = session()
  const start = balance()
  const path = 'courses/vision/artifacts'
  const upload = call(path, { method: 'POST', body: { file: { name: 'sample.pdf' }, doc_type: 'lecture' } })
  assert.ok(!call(path).some((f) => f.id === upload.id))
  for (let i = 0; i < 2; i++)
    call('admin/artifacts/' + upload.id + '/approve', { adminKey: 'demo', method: 'PATCH' })
  assert.ok(call(path).some((f) => f.id === upload.id))
  assert.equal(balance(), start + 1)
  assert.equal(session().balance(), start)
})
test('notes are isolated between courses and pages', () => {
  const { call } = session()
  const content = [{ type: 'paragraph', content: 'Example' }]
  call('notes/block', { method: 'PUT', body: { course_id: 'vision', page: 2, content } })
  assert.deepEqual(call('notes/block', { query: { course_id: 'vision', page: 2 } }).content, content)
  assert.deepEqual(call('notes/block', { query: { course_id: 'vision' } }).content, [])
  assert.deepEqual(call('notes/block', { query: { course_id: 'ml', page: 2 } }).content, [])
})

test('direct questions have no citations and an unavailable group never spends credits', () => {
  const { call, balance } = session()
  const post = (body) => call('courses/vision/generate/ask', { method: 'POST', body })
  assert.deepEqual(post({ context_mode: 'all' }).sources, [])
  const group = call('courses/vision/scope-sets')[0]
  const result = post({ scope_set_id: group.id, require_context: true })
  assert.equal(result.sources[0].artifact_id, group.artifact_ids[0])
  const before = balance()
  call('courses/vision/scope-sets/' + group.id + '/items', { method: 'PUT', body: { artifact_ids: [] } })
  for (const body of [
    { scope_set_id: group.id, require_context: true },
    { context_mode: 'revision', require_context: 'true' },
  ]) {
    assert.throws(
      () => post(body),
      (r) => r.status === 422,
    )
  }
  assert.equal(before, balance())
})

test('preview displays the selected note or answer sample and discards the bytes on reset', async () => {
  const { openImage } = await import('./images.mjs')
  const db = createDemo('http://127.0.0.1')
  const post = (path, body) =>
    handle(db, {
      path,
      parts: path.split('/'),
      method: 'POST',
      query: {},
      body,
      token: 'Bearer preview-student',
    })
  const bytes = Buffer.from('89504e470d0a1a0a', 'hex')
  const first = await post('notes/block/upload', { image: new Blob([bytes], { type: 'image/png' }) })
  const second = await post('courses/vision/exam/answer-image', {
    data: bytes.toString('base64'),
    mime_type: 'image/png',
  })
  assert.notEqual(first.url, second.url)
  for (const { url } of [first, second]) {
    const path = new URL(url).pathname
    const response = openImage(db, path)
    assert.equal(response.headers.get('Content-Type'), 'image/png')
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
    assert.throws(
      () => openImage(createDemo('http://127.0.0.1'), path),
      (e) => e.status === 404,
    )
  }
  await assert.rejects(
    post('notes/block/upload', { image: new Blob(['<svg/>'], { type: 'image/png' }) }),
    (e) => e.status === 422,
  )
})

test('study examples have equivalent English and Chinese, with unmodified keys', () => {
  const { all } = createDemo('http://127.0.0.1')
  for (const course of all) {
    const paired = (t) => assert.match(t, /【English】\s*[A-Za-z*][\s\S]+【中文】[\s\S]*[\p{Script=Han}]/u)
    paired(course.reply)
    assert.equal(
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Australia/Sydney', hour: '2-digit' }).format(
        new Date(course.info.exam_date),
      ),
      '09',
    )
    for (const c of course.cards) {
      for (const part of [c.question ?? c.front, ...(c.options ?? [])]) {
        assert.ok(part)
        assert.ok(translated(part, 'zh'))
        assert.equal(translated(translated(part, 'zh'), 'en'), part)
      }
      paired(c.back ?? c.explanation)
      if (c.type === 'mcq') assert.match(c.answer, /^[A-D]$/)
    }
    for (const q of course.questions) {
      paired(q.explanation)
      if (q.question_type === 'short_answer') paired(q.correct_answer)
    }
  }
})
test('preview translation maps real examples and fails visibly on unknown input', () => {
  const { call, balance } = session(),
    initial = balance()
  const request = (texts) =>
    call('courses/vision/generate/translate', { method: 'POST', body: { texts, target_lang: 'zh' } })
  assert.deepEqual(request(['Median', 'Mean']).translations, ['中值滤波', '均值滤波'])
  assert.throws(
    () => request(['unknown']),
    (r) => r instanceof Response && r.status === 502,
  )
  assert.equal(balance(), initial)
})

test('guest sample glosses do not unlock paid actions, change the ledger or cross courses', () => {
  const { call, balance } = session()
  const initial = balance()
  const post = (path, texts) =>
    call(path, { token: 'Bearer preview-guest', method: 'POST', body: { texts, target_lang: 'zh' } })
  const lookup = 'courses/vision/generate/translate'
  assert.deepEqual(
    post(lookup, ['Why apply Gaussian smoothing before edge detection?', 'Median']).translations,
    ['为什么要在边缘检测前先做高斯平滑？', '中值滤波'],
  )
  for (const path of [
    'courses/ml/generate/translate',
    'courses/vision/generate/ask',
    'courses/vision/generate/flashcards',
    'courses/vision/flashcard-mistakes',
    'notes/block',
    'enrollments',
  ]) {
    assert.throws(
      () => post(path, ['Mean']),
      (r) => r instanceof Response && r.status === 403,
    )
  }
  assert.throws(
    () => post(lookup, ['unsupplied material']),
    (r) => r instanceof Response && r.status === 502,
  )
  assert.equal(balance(), initial)
})

test('review forms return a labelled example for the right card and charge just one sample question', () => {
  const { call, balance } = session()
  const cost = balance()
  const result = call('courses/vision/generate/ask', {
    method: 'POST',
    body: {
      context_mode: 'all',
      question:
        'Check my reasoning and English. Explain edits in Chinese.\n\nQuestion · Why apply Gaussian smoothing before edge detection?\n\nMy answer · Please do not echo my draft.',
    },
  })
  assert.equal(cost - balance(), 20)
  assert.match(result.answer, /【English】[\s\S]*spurious edges[\s\S]*【中文】[\s\S]*伪边缘/)
  assert.match(result.answer, /未对你的试答进行评分/)
  assert.doesNotMatch(result.answer, /Please do not echo/)
  assert.deepEqual(result.sources, [])
})

test('planner uses the local task day, including the Sydney to Los Angeles date change', () => {
  const c = createDemo('http://127.0.0.1').all[0]
  c.info.exam_date = '2026-12-28T22:00:00Z'
  const instant = new Date('2026-12-23T01:00:00Z')
  const west = planFor(c, 'America/Los_Angeles', instant)
  const east = planFor(c, 'Australia/Sydney', instant)
  assert.equal(west.today, '2026-12-22')
  assert.equal(west.days[0].date, west.today)
  assert.equal(west.exam_date, '2026-12-28')
  assert.equal(west.remaining_days, 6)
  assert.equal(east.today, '2026-12-23')
  assert.equal(east.exam_date, '2026-12-29')
  c.info.exam_date = '2026-12-29'
  assert.equal(planFor(c, 'America/Los_Angeles', instant).exam_date, c.info.exam_date)
  const { call } = session()
  assert.throws(
    () => call('courses/vision/planner', { query: { time_zone: 'Unknown/Bad' } }),
    (err) => err.status === 422,
  )
})

test('standalone lesson captions are limited to the sample studio lesson and a signed-in student', () => {
  const { call, balance } = session()
  const initial = balance()
  const path = 'studio/jobs/lesson-vision/translate'
  const options = { method: 'POST', body: { texts: ['核心概念', '图像滤波与边缘检测'], target_lang: 'en' } }
  assert.deepEqual(call(path, options).translations, ['Key concepts', 'Image filtering and edge detection'])
  assert.throws(
    () => call(path, { ...options, token: 'Bearer preview-guest' }),
    (e) => e.status === 403,
  )
  assert.throws(
    () => call(path, { ...options, token: '' }),
    (e) => e.status === 401,
  )
  assert.throws(
    () => call('studio/jobs/other/translate', options),
    (e) => e.status === 404,
  )
  assert.equal(initial, balance())
})

test('week two questions cite only the opened file and never spend for a missing file', async () => {
  const { call, balance } = session()
  const files = call('courses/vision/artifacts')
  const lab = files.find((f) => f.week === 2)
  assert.notEqual(lab.storage_url, files[0].storage_url)
  const ask = (id) =>
    call('courses/vision/generate/ask/file/' + id + '/stream', {
      method: 'POST',
      body: { question: 'Why perpendicular?' },
    })
  const start = balance()
  for (const id of [999, files.find((f) => f.is_locked).id, call('courses/ml/artifacts')[0].id])
    assert.throws(
      () => ask(id),
      (e) => e.status === 422,
    )
  assert.equal(balance(), start)
  const answer = await ask(lab.id).text()
  assert.ok(
    answer.includes('perpendicular') &&
      answer.includes('垂直') &&
      answer.includes(lab.file_name) &&
      !answer.includes(files[0].file_name),
  )
  assert.equal(balance(), start - 20)
  const quiz = call('courses/vision/generate/quiz', {
    method: 'POST',
    key: 'lab-quiz',
    body: { artifact_ids: [lab.id] },
  })
  const job = call('courses/vision/jobs/' + quiz.job_id)
  const output = call('courses/vision/outputs/' + job.output_id)
  const content = JSON.parse(output.content)
  assert.equal(content.sources[0].artifact_id, lab.id)
  assert.ok(content.questions.length > 0)
  assert.ok(content.questions.every((q) => q.source_artifact_id === lab.id))
  assert.equal(balance(), start - 120)
})

test('completion remains visible in the local day and moves to history at midnight', () => {
  const c = createDemo('http://127.0.0.1').all[0]
  c.info.exam_date = '2026-12-29'
  c.done.set('k0', '2026-12-23T12:58:00Z')
  c.done.set('p0', '2026-12-23T12:58:00Z')
  const early = planFor(c, 'Australia/Sydney', new Date('2026-12-23T12:59:00Z'))
  assert.equal(early.days[0].knowledge_points[0].done, true)
  assert.equal(early.days[0].papers[0].done, true)
  assert.equal(early.completed.papers.length, 0)
  const tomorrow = planFor(c, 'Australia/Sydney', new Date('2026-12-23T13:01:00Z'))
  assert.equal(tomorrow.completed.papers.length, 1)
  assert.equal(tomorrow.days[0].knowledge_points[0].id, 'k1')
  assert.deepEqual(early.stats, tomorrow.stats)
})

test('separate ids keep past and mock mistakes and favourites independent across attempts', () => {
  const { call, balance } = session()
  const start = balance()
  const exam = 'courses/vision/exam/'
  const mock = (key) => {
    const { session_id } = call(exam + 'mock/generate', { method: 'POST', key })
    const questions = call(exam + 'questions', { query: { mock_session_id: session_id } }).questions
    assert.ok(
      questions.every(
        (q) => q.mock_session_id === session_id && q.source_type === 'mock' && q.artifact_id === null,
      ),
    )
    return questions[0]
  }
  const past = call(exam + 'questions', { query: { artifact_id: 4 } }).questions[0]
  const sample = mock('one')
  const another = mock('two')
  assert.equal(new Set([past.id, sample.id, another.id]).size, 3)
  assert.equal(mock('one').id, sample.id)
  assert.equal(call(exam + 'mock/sessions').length, 2)
  const wrong = { question_id: sample.id, user_answer: 'A' }
  const fail = (error) => error.status === 404
  assert.throws(
    () => call('courses/ml/exam/questions', { query: { mock_session_id: sample.mock_session_id } }),
    fail,
  )
  assert.throws(
    () =>
      call(exam + 'submit', {
        method: 'POST',
        key: 'bad',
        body: { answers: [wrong, { question_id: 999999, user_answer: 'C' }] },
      }),
    fail,
  )
  assert.deepEqual(
    call(exam + 'mistakes').map((q) => q.question_id),
    [past.id],
  )
  const submit = { method: 'POST', key: 'mock-one', body: { answers: [wrong] } }
  const first = call(exam + 'submit', submit)
  assert.equal(first.results[0].is_correct, false)
  assert.deepEqual(call(exam + 'submit', submit), first)
  for (const q of [past, sample]) call(exam + 'favorites/' + q.id, { method: 'POST' })
  const reopened = (query) => call(exam + 'questions', { query }).questions.map((q) => q.is_favorite)
  assert.deepEqual(reopened({ artifact_id: 4 }), [true, false, false])
  assert.deepEqual(reopened({ mock_session_id: sample.mock_session_id }), [true, false, false])
  assert.deepEqual(reopened({ mock_session_id: another.mock_session_id }), [false, false, false])
  assert.deepEqual(
    call(exam + 'favorites').map((q) => q.source_type),
    ['past_exam', 'mock'],
  )
  assert.deepEqual(
    call('exam/favorites').map((q) => q.id),
    [past.id, sample.id],
  )
  assert.deepEqual(
    call(exam + 'mistakes').map((q) => q.source_type),
    ['mock', 'past_exam'],
  )
  call(exam + 'favorites/' + sample.id, { method: 'POST' })
  assert.deepEqual(reopened({ mock_session_id: sample.mock_session_id }), [false, false, false])
  assert.deepEqual(reopened({ artifact_id: 4 }), [true, false, false])
  call('exam/mistakes/' + sample.id, { method: 'PATCH' })
  assert.deepEqual(
    call(exam + 'mistakes').map((q) => q.mistake_status),
    ['mastered', 'active'],
  )
  assert.equal(balance(), start - 250)
})
