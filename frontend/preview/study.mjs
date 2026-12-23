import { answer as pair, translated } from './bilingual.mjs'
import { sampleReply } from './material.mjs'
import { shareImage } from './images.mjs'
import { planFor } from './data.mjs'
import { ok, now, byId, nextId, remove, charge, submit, grade, stream, fail, allQuestions } from './state.mjs'

// A worked example is used in the local review flow. We never grade free text here.
function reviewSample(course, question) {
  if (typeof question !== 'string' || !/\n\n(?:我的试答|My answer) · /.test(question)) return
  const card = course.cards.find(
    (item) =>
      item.type === 'vocab' &&
      ['原题', 'Question'].some((label) => question.includes('\n\n' + label + ' · ' + item.front + '\n\n')),
  )
  if (!card) return
  if (course.info.id === 'vision' && card === course.cards[0]) {
    return pair(
      '**Example revision**\n\nGaussian smoothing suppresses high-frequency noise before differentiation, reducing spurious edges.\n\nUse “before differentiation” to state when smoothing occurs. “Spurious edges” is more precise than “false results”.\n\n*Local example only. Your draft was not graded.*',
      '**修改示例**\n\n高斯平滑在求导前抑制高频噪声，从而减少伪边缘。\n\n用 “before differentiation” 明确处理顺序。“spurious edges”（伪边缘）比笼统的 “false results”（错误结果）更准确。\n\n*本地示例，未对你的试答进行评分。*',
    )
  }
  return card.back
    .replace('【English】', '【English】\n*Example answer only. Your draft was not graded.*\n')
    .replace('【中文】', '【中文】\n*本地参考答案，未对你的试答进行评分。*\n')
}

export function study(db, c, { method, query, body, parts, key }) {
  const [area, action, id] = parts
  const path = parts.join('/')
  const course_id = c.info.id
  const writing = method !== 'GET'
  if (!area) return c.info
  if (area === 'review-count' && !writing)
    return {
      active: [...db.mistakes, ...db.missedCards].filter(
        (row) => row.course_id === course_id && row.mistake_status === 'active',
      ).length,
    }
  if (area === 'outputs')
    return action
      ? byId(c.outputs, action)
      : c.outputs.filter((row) => !query.output_type || query.output_type === row.output_type)
  if (area === 'job-requests') return db.receipts.get(action)
  if (area === 'jobs') return db.jobs.get(action)
  if (area === 'artifacts') {
    if (!action) {
      if (!writing)
        return c.files
          .filter((f) => f.status === (query.status || 'approved'))
          .map((f) => (f.is_locked ? { ...f, storage_url: null } : f))
      const row = {
        id: db.fileId++,
        course_id,
        created_at: now(),
        doc_type: body.doc_type,
        file_name: body.file?.name || '示例.pdf',
        uploaded_by: 'student',
        status: 'pending',
        file_type: 'pdf',
        storage_url: db.origin + '/__preview/material/' + course_id,
      }
      c.files.unshift(row)
      return row
    }
    if (action === 'unlock-all') {
      const rows = c.files.filter((f) => f.is_locked)
      if (rows.length) charge(db, rows.length * 50, 'unlock_upload')
      rows.forEach((f) => (f.is_locked = false))
      return {
        ...ok,
        locked_count: rows.length,
        unlocked_count: rows.length,
        credits_spent: rows.length * 50,
      }
    }
    const file = byId(c.files, action)
    if (id === 'unlock') {
      const already_unlocked = !file.is_locked
      if (!already_unlocked) charge(db, 50, 'unlock_upload')
      file.is_locked = false
      return { ...ok, already_unlocked, storage_url: file.storage_url }
    }
    if (id === 'doc-type') return Object.assign(file, { doc_type: body.doc_type })
    if (method === 'DELETE') {
      c.files = remove(c.files, action)
      return ok
    }
  }
  if (area === 'scope-sets') {
    if (!writing) return c.scopes
    if (method === 'DELETE') {
      c.scopes = remove(c.scopes, action)
      return ok
    }
    if (action)
      return Object.assign(
        byId(c.scopes, action),
        id === 'items' ? { artifact_ids: body.artifact_ids } : { name: body.name },
      )
    const row = { id: nextId(c.scopes), name: body.name, course_id, artifact_ids: [], created_at: now() }
    c.scopes.push(row)
    return row
  }
  if (area === 'flashcard-mistakes') {
    if (!writing)
      return db.missedCards.filter(
        (row) =>
          row.course_id === course_id &&
          (!query.status || query.status === 'all' || row.mistake_status === query.status),
      )
    if (method === 'DELETE') {
      db.missedCards = remove(db.missedCards, action)
      return ok
    }
    if (method === 'PATCH') {
      byId(db.missedCards, action).mistake_status = body.mistake_status
      return ok
    }
    const same = db.missedCards.find(
      (row) =>
        row.course_id === course_id && row.output_id === body.output_id && row.card_index === body.card_index,
    )
    if (same) {
      Object.assign(same, body, { mistake_status: 'active', mastered_at: null })
      return same
    }
    const row = {
      ...body,
      id: nextId(db.missedCards),
      course_id,
      mistake_status: 'active',
      created_at: now(),
    }
    db.missedCards.unshift(row)
    return row
  }
  if (area === 'planner') {
    if (action === 'toggle') {
      if (body.done) c.done.set(body.item_id, now())
      else c.done.delete(body.item_id)
      return ok
    }
    try {
      return planFor(c, query.time_zone)
    } catch (error) {
      if (error instanceof RangeError) fail(422, 'Unknown time zone')
      throw error
    }
  }
  if (area === 'course-content' && ['summary', 'outline'].includes(action)) {
    if (id === 'status')
      return {
        status:
          c.published[action] === 'published'
            ? c.access.has(action)
              ? 'unlocked'
              : 'locked'
            : 'not_published',
        credits_required: 300,
      }
    if (id === 'unlock') {
      const already_unlocked = c.access.has(action)
      if (!already_unlocked) charge(db, 300, 'unlock_' + action)
      c.access.add(action)
      return { ...ok, already_unlocked, credits_spent: already_unlocked ? 0 : 300 }
    }
    return { content_json: c[action], status: c.published[action], updated_at: now() }
  }
  if (path === 'generate/translate')
    return {
      translations: body.texts.map(
        (t) => translated(t, body.target_lang) ?? fail(502, 'TRANSLATION_UNAVAILABLE'),
      ),
    }
  if (area === 'generate' && ['flashcards', 'quiz'].includes(action))
    return submit(db, c, action, key, body.artifact_ids)
  if (area === 'generate' && ['ask', 'ask-image'].includes(action)) {
    const one = id === 'file'
    if (one && (body.scope_set_id != null || !/^[1-9]\d*$/.test(parts[3]))) fail(422, 'NO_STUDY_MATERIAL')
    const ids = one
      ? [Number(parts[3])]
      : body.scope_set_id != null
        ? byId(c.scopes, body.scope_set_id).artifact_ids
        : null
    const file = c.files.find((f) => {
      if (f.is_locked || f.status !== 'approved') return false
      if (ids) return ids.includes(f.id)
      if (body.context_mode === 'revision') return f.doc_type === 'revision'
      return body.context_mode === 'materials'
    })
    if ((one || body.require_context === true || body.require_context === 'true') && !file) {
      fail(422, 'NO_STUDY_MATERIAL')
    }
    charge(db, 20, 'gen_ask')
    const answer = {
      answer: one
        ? sampleReply(c, file, body.question ?? body.query_text ?? '')
        : (reviewSample(c, body.question) ?? c.reply),
      sources: file
        ? [{ artifact_id: file.id, file_name: file.file_name, storage_url: file.storage_url }]
        : [],
      image_url: null,
      model_used: '本地样例',
    }
    return parts.at(-1) === 'stream' ? stream(answer) : answer
  }
  if (path === 'exam/mock/generate') return submit(db, c, 'exam_mock', key)
  if (path === 'exam/mock/sessions') return c.mocks
  if (path === 'exam/past-exams')
    return c.files
      .filter((f) => f.doc_type === 'past_exam' && f.status === 'approved')
      .map((f) => ({
        artifact_id: f.id,
        file_name: f.file_name,
        created_at: f.created_at,
        question_count: c.questions.length,
        is_unlocked: c.paperAccess,
      }))
  if (action === 'past' && parts[3] === 'unlock') {
    const newly_unlocked = !c.paperAccess
    if (newly_unlocked) charge(db, 150, 'exam_past_unlock')
    c.paperAccess = true
    return { ...ok, newly_unlocked }
  }
  if (path === 'exam/questions') {
    const questions = query.mock_session_id
      ? (c.mockQuestions.get(query.mock_session_id) ?? fail(404, '没有这份模拟卷。'))
      : c.questions
    return {
      questions: questions.map((q) => ({ ...q, is_favorite: c.favorites.has(q.id) })),
      total: questions.length,
    }
  }
  if (path === 'exam/answer-image') return shareImage(db, body)
  if (path === 'exam/submit') return grade(db, c, body, key)
  if (area === 'exam' && action === 'submissions') return c.answers.get(id)
  if (area === 'exam' && action === 'favorites') {
    const questions = allQuestions(c)
    if (!writing) return questions.filter((q) => c.favorites.has(q.id))
    const value = byId(questions, id).id
    if (c.favorites.has(value)) c.favorites.delete(value)
    else c.favorites.add(value)
    return { is_favorite: c.favorites.has(value) }
  }
  if (path === 'exam/mistakes') return db.mistakes.filter((row) => row.course_id === course_id)
  fail(404, '这个操作未包含在样例中。')
}
