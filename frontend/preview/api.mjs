import { shareImage } from './images.mjs'
import { randomUUID } from 'node:crypto'
import { admin } from './admin.mjs'
import { study } from './study.mjs'
import { now, charge, fail, ok, submit, allQuestions } from './state.mjs'

function review(c, action, body, write) {
  if (action === 'settings') {
    if (write) c.settings = body
    return c.settings
  }
  if (action === 'progress') {
    if (!write) return c.progress
    for (const update of body.updates) {
      const row = c.progress.find((r) => r.node_id === update.node_id)
      if (row) Object.assign(row, update)
      else c.progress.push({ ...update, course_id: c.info.id })
    }
    return { ...ok, updated: body.updates.length }
  }
  if (action === 'today-plan') {
    const nodes = body.outline_nodes.filter((node) => !node.done)
    const selected = nodes.slice(0, Math.ceil(nodes.length / Math.max(1, c.until)))
    return {
      node_ids: selected.map((n) => n.node_id),
      total_undone: nodes.length,
      target_count: selected.length,
      remaining_days: c.until,
    }
  }
}
function notes(db, action, body, query, write) {
  const course = body.course_id || query.course_id || 'common'
  if (!db.notes.has(course)) db.notes.set(course, new Map())
  const pages = db.notes.get(course)
  const page = Number(query.page || body.page || 1)
  if (action === 'pages') return { pages: [...new Set([1, ...pages.keys()])].sort((a, b) => a - b) }
  if (action === 'upload') return shareImage(db, body)
  if (write) {
    pages.set(page, body.content)
    return ok
  }
  return { content: pages.get(page) || [] }
}

export function handle(db, req) {
  const { path, parts, query, method, body, token, key } = req
  const [area, id, action] = parts
  const get = method === 'GET'
  const course = (code) => db.all.find((c) => c.info.id === code) ?? fail(404, '未找到这门样例课程。')
  if (
    area === 'admin' ||
    (area === 'courses' && action === 'course-content' && ['admin', 'refine'].includes(parts[4]))
  )
    return admin(db, req)
  const guest = token === 'Bearer preview-guest'
  if (area === 'auth') {
    if (id === 'me') {
      if (!guest && token !== 'Bearer preview-student') fail(401, '请先登录预览。')
      return guest
        ? { ...db.student, id: 'guest', email: 'guest@example.test', is_guest: true }
        : { ...db.student, is_guest: false }
    }
    if (id === 'register') return { status: 'otp_sent', email: body.email }
    if (['guest-token', 'login', 'verify-otp', 'refresh'].includes(id)) {
      const role = id === 'guest-token' || body.refresh_token === 'preview-guest' ? 'guest' : 'student'
      return {
        access_token: 'preview-' + role,
        refresh_token: 'preview-' + role,
        expires_in: 3600,
        token_type: 'bearer',
      }
    }
    return { ...ok, message: '仅模拟，不发送邮件。' }
  }
  // This POST is a lookup against the built-in bilingual sample glossary.
  // Keep it limited to the guest course. It never invokes a provider or creates a job.
  const sampleLookup = method === 'POST' && path === 'courses/vision/generate/translate'
  if (guest && !get && !sampleLookup && path !== 'api/review/today-plan')
    fail(403, '预览访客只读，请切换到学生身份。')
  if (area === 'courses' && action === 'review-count' && token !== 'Bearer preview-student')
    fail(403, '仅登录学生可查')
  if (path === 'courses') return db.all.map((c) => c.info)
  if (area === 'courses') return study(db, course(id), { ...req, parts: parts.slice(2) })
  if (area === 'enrollments') {
    const ids = guest ? ['vision'] : db.enrolled
    const term = { term: 'T3', year: new Date().getFullYear() }
    if (id === 'status')
      return {
        current_term: term.term,
        current_year: term.year,
        enrolled_course_ids: ids,
        slots_used: ids.length,
        slots_remaining: 4 - ids.length,
        max_per_term: 4,
        enrollment_cost: 100,
      }
    if (id === 'check') return { ...term, enrolled: ids.includes(action) }
    if (get) return ids.map((course_id, index) => ({ id: index + 1, ...term, course_id, created_at: now() }))
    const { course_id } = body
    if (!ids.includes(course_id)) {
      if (ids.length >= 4) fail(400, '本学期名额已满。')
      charge(db, 100, 'enroll_course')
      ids.push(course_id)
    }
    return { ...ok, ...term, enrollment: { course_id } }
  }
  if (path === 'credits/balance') return { balance: guest ? 0 : db.balance() }
  if (path === 'credits/transactions') return guest ? [] : db.trades
  if (area === 'credits') fail(400, '本地预览不连接支付服务。')
  if (path === 'feedback') {
    const entry = {
      id: randomUUID(),
      user_id: 'student',
      created_at: now(),
      content: body.content,
      page_url: body.page_url,
      status: 'pending',
    }
    db.feedback.unshift(entry)
    return { ...ok, id: entry.id }
  }
  if (path === 'exam/favorites')
    return db.all.flatMap((c) => allQuestions(c).filter((q) => c.favorites.has(q.id)))
  if (area === 'exam' && id === 'mistakes') {
    if (get) return db.mistakes
    if (method === 'DELETE') db.mistakes = db.mistakes.filter((q) => q.question_id !== Number(action))
    else for (const q of db.mistakes) if (q.question_id === Number(action)) q.mistake_status = 'mastered'
    return ok
  }
  if (area === 'flashcard-mistakes')
    return db.missedCards.filter((row) => !query.status || row.mistake_status === query.status)
  if (area === 'notes' && id === 'block') return notes(db, action, body, query, !get)
  if (path === 'studio/jobs/lesson-vision/translate' && method === 'POST') {
    if (token !== 'Bearer preview-student') fail(401, '请先登录预览。')
    return study(db, course('vision'), { ...req, parts: ['generate', 'translate'] })
  }
  if (path === 'api/classroom/lesson-vision/classroom') {
    const { lesson } = course('vision')
    return {
      success: true,
      classroom: {
        id: lesson.id,
        stage: { id: lesson.id, name: lesson.title },
        scenes: lesson.scenes.map((scene) => ({
          ...scene,
          stageId: lesson.id,
          actions: scene.type === 'slide' ? [{ type: 'speech', text: scene.content.explanation }] : [],
          content:
            scene.type === 'slide'
              ? {
                  type: 'slide',
                  canvas: {
                    elements: [
                      { type: 'text', top: 0, left: 0, content: scene.content.subheading },
                      ...scene.content.bullets.map((content, i) => ({
                        type: 'text',
                        top: 20 * (i + 1),
                        left: 0,
                        content,
                      })),
                      ...(scene.order === 1
                        ? [{ type: 'latex', left: 0, top: 100, latex: 'G = \\sqrt{G_x^2 + G_y^2}' }]
                        : []),
                    ],
                  },
                }
              : { type: scene.type, ...scene.content },
        })),
      },
    }
  }
  if (path === 'generate/explain-with-image') return { image_data_url: null }
  if (area === 'api' && id === 'review')
    return review(course(body.course_id || query.courseId), action, body, !get)
  if (area === 'classroom') {
    if (id === 'generate') return submit(db, course(body.course_id), 'classroom', key)
    if (id === 'jobs') return db.jobs.get(action)
    if (id === 'list') return course(action).lessons
    return db.all.flatMap((c) => c.lessons).find((lesson) => lesson.id === id)
  }
  fail(404, '本地预览没有这项服务。')
}
