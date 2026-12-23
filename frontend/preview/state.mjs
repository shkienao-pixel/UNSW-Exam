import { sampleCards } from './material.mjs'
import { answer } from './bilingual.mjs'
import { randomUUID } from 'node:crypto'
import { days } from './data.mjs'

export const ok = { ok: true }
export const now = () => days(0)
export const nextId = (rows) => Math.max(0, ...rows.map((item) => item.id)) + 1
export const byId = (rows, id) =>
  rows.find((item) => String(item.id) === String(id)) ?? fail(404, '预览内容不存在，请还原样例。')
export const remove = (items, id) => items.filter((row) => String(row.id) !== String(id))
export function fail(status, detail) {
  throw Response.json({ detail }, { status })
}
export const charge = (db, amount, type) => {
  if (db.balance() < amount)
    throw Response.json(
      { detail: 'INSUFFICIENT_CREDITS', balance: db.balance(), required: amount },
      { status: 402 },
    )
  db.record(-amount, type)
}
export function allQuestions(c) {
  return [...c.questions, ...Array.from(c.mockQuestions.values()).flat()]
}
export function submit(db, c, kind, key, selected) {
  if (key && db.receipts.has(key)) return db.receipts.get(key)
  const files = selected?.map((id) =>
    c.files.find((f) => f.id === id && f.status === 'approved' && !f.is_locked),
  )
  if (files && (!files.length || files.some((f) => !f))) fail(422, 'NO_STUDY_MATERIAL')
  const job_id = randomUUID()
  const receipt = { job_id, job_type: kind }
  const job = { id: job_id, course_id: c.info.id, job_type: kind, status: 'done' }
  charge(db, kind === 'classroom' ? 300 : 100, 'gen_' + kind)
  if (kind === 'classroom') {
    const entry = { ...c.lesson, id: 'lesson-' + job_id, created_at: now() }
    c.lessons.unshift(entry)
    Object.assign(job, { job_id, status: 'succeeded', progress: 100, classroom_id: entry.id })
  } else if (kind === 'exam_mock') {
    receipt.session_id = randomUUID()
    c.mockQuestions.set(
      receipt.session_id,
      c.questions.map((q) => ({
        ...q,
        id: ++db.questionId,
        source_type: 'mock',
        mock_session_id: receipt.session_id,
        artifact_id: null,
        created_at: now(),
      })),
    )
    c.mocks.unshift({ session_id: receipt.session_id, question_count: c.questions.length, created_at: now() })
  } else {
    job.output_id = nextId(c.outputs)
    const prior = c.outputs.findLast((row) => row.output_type === kind)
    let content = prior.content
    if (files?.length === 1) {
      const file = files[0]
      const selectedCards = sampleCards(c, file)
      const practice = selectedCards
        .filter((card) => card.type === 'mcq')
        .map((q) => ({ ...q, source_artifact_id: file.id }))
      content = JSON.stringify(
        kind === 'quiz'
          ? {
              questions: practice,
              sources: [{ artifact_id: file.id, file_name: file.file_name, storage_url: file.storage_url }],
            }
          : selectedCards,
      )
    }
    c.outputs.unshift({ ...prior, content, id: job.output_id, created_at: now() })
  }
  db.jobs.set(job_id, job)
  if (key) db.receipts.set(key, receipt)
  return receipt
}

export function grade(db, c, body, key) {
  if (key && c.answers.has(key)) return c.answers.get(key)
  const questions = allQuestions(c)
  const submitted = body.answers.map(({ question_id, user_answer }) => ({
    q: byId(questions, question_id),
    user_answer,
  }))
  charge(db, 50, 'exam_submit')
  const results = submitted.map(({ q, user_answer }) => {
    const question_id = q.id
    const is_correct = q.question_type === 'mcq' ? q.correct_answer === user_answer : null
    if (is_correct === false) {
      db.mistakes = db.mistakes.filter((row) => row.course_id !== q.course_id || row.question_id !== q.id)
      db.mistakes.unshift({
        ...q,
        question_id,
        user_answer,
        is_correct,
        mistake_status: 'active',
        created_at: now(),
      })
    }
    return {
      question_id,
      is_correct,
      feedback:
        is_correct === null
          ? answer('Compare your work with the model answer.', '请对照参考答案自评。')
          : is_correct
            ? answer('Correct.', '回答正确！')
            : answer(
                'The correct option is ' + q.correct_answer + '.',
                '正确选项为 ' + q.correct_answer + '。',
              ),
    }
  })
  const receipt = { status: 'done', results }
  if (key) c.answers.set(key, receipt)
  return receipt
}
export function stream(answer) {
  const payloads = [
    { type: 'status', phase: 'generating' },
    ...answer.answer.match(/[\s\S]{1,16}/gu).map((text) => ({ type: 'token', text })),
    { ...answer, type: 'done' },
  ]
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream({
      async pull(controller) {
        if (!payloads.length) {
          controller.close()
          return
        }
        const json = JSON.stringify(payloads.shift())
        controller.enqueue(encoder.encode('data: ' + json + '\n\n'))
        await new Promise((resolve) => setTimeout(resolve, 55))
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
  )
}
