import { translated } from './bilingual.mjs'
import { randomUUID } from 'node:crypto'
import { createDemo, planFor } from './data.mjs'
import { ok, now, byId, remove, fail } from './state.mjs'

function newCourse(db, body) {
  const info = { ...body, id: randomUUID(), created_at: now() }
  const c = createDemo(db.origin).all[0]
  Object.assign(c, {
    info,
    files: [],
    scopes: [],
    outputs: [],
    questions: [],
    lessons: [],
    published: { summary: 'not_generated', outline: 'not_generated' },
    blueprint: null,
  })
  db.all.push(c)
  return info
}
function blueprint(c) {
  const { days } = planFor(c)
  return { knowledge_points: days.flatMap((d) => d.knowledge_points), papers: days.flatMap((d) => d.papers) }
}
export function admin(db, { parts, body, query, method, adminKey }) {
  if (adminKey !== 'demo') fail(403, '这里只接受预览密钥 demo。')
  const [prefix, entity, id, action, operation] = parts
  if (entity === 'questions' && id === 'translate' && method === 'POST')
    return {
      translations: body.texts.map(
        (text) => translated(text, body.target_lang) ?? fail(502, 'TRANSLATION_UNAVAILABLE'),
      ),
    }
  const get = method === 'GET'
  const del = method === 'DELETE'
  const filtered = (rows) => rows.filter((r) => !query.status || r.status === query.status)
  const course = (code) => db.all.find((c) => c.info.id === code) ?? fail(404, '样例课程不存在。')
  if (prefix === 'courses') {
    const c = course(entity)
    if (!['outline', 'summary'].includes(action)) fail(404, '未收录此内容。')
    if (operation === 'refine') fail(400, '预览未连接模型。')
    if (!get) {
      if (body.content_json) c[action] = body.content_json
      c.published[action] = body.status || 'published'
    }
    return { status: c.published[action], content_json: c[action], updated_at: now() }
  }
  if (entity === 'courses') {
    if (!id) return get ? db.all.map((c) => c.info) : newCourse(db, body)
    const c = course(id)
    if (del) {
      db.all = db.all.filter((row) => row !== c)
      db.enrolled = db.enrolled.filter((row) => row !== id)
      return ok
    }
    if (action === 'artifacts') {
      const file = {
        id: db.fileId++,
        course_id: id,
        file_name: body.file?.name || body.display_name,
        file_type: body.file ? 'pdf' : 'url',
        doc_type: body.doc_type,
        status: 'approved',
        storage_url: db.origin + '/__preview/material/' + id,
        created_at: now(),
      }
      c.files.unshift(file)
      return file
    }
    if (action === 'extraction-status') return { total: 1, done: 1, failed: 0, extracting: 0 }
    if (action === 'extract-all-questions') return { count: c.questions.length }
    if (action === 'reindex') return { processed: c.files.length, chunks: c.files.length, errors: 0 }
    return Object.assign(c.info, { exam_date: body.exam_date })
  }
  if (entity === 'artifacts') {
    if (!id)
      return filtered(
        db.all.filter((c) => !query.course_id || c.info.id === query.course_id).flatMap((c) => c.files),
      )
    const c = db.all.find((row) => row.files.some((f) => f.id === Number(id))) ?? fail(404, '未找到此资料。')
    const file = byId(c.files, id)
    if (action === 'questions') return c.questions
    if (action === 'approve') {
      if (file.status === 'pending' && file.uploaded_by === 'student')
        db.record(1, 'artifact_approved', file.file_name)
      file.status = 'approved'
    }
    if (action === 'reject') Object.assign(file, { status: 'rejected', reject_reason: body.reason })
    if (action === 'doc-type') file.doc_type = body.doc_type
    if (action === 'week') file.week = body.week
    if (del) c.files = remove(c.files, id)
    return ok
  }
  if (entity === 'questions' && del) {
    for (const c of db.all) c.questions = remove(c.questions, id)
    return ok
  }
  if (entity === 'users') {
    if (!id) return db.users
    if (id === 'credits') return { student: db.balance(), reader: db.readerBalance }
    if (del) {
      db.users = remove(db.users, id)
      return { ...ok, id, balance_cleared: true }
    }
    if (action === 'confirm-email') {
      byId(db.users, id).email_confirmed = true
      return ok
    }
    if (action === 'credits') {
      const n = Number(body.amount) * (body.action === 'add' ? 1 : -1)
      if (id === 'student') db.record(n, 'admin_grant', body.note)
      else db.readerBalance += n
      return { balance: id === 'student' ? db.balance() : db.readerBalance }
    }
  }
  if (entity === 'planner') {
    const c = course(id)
    if (del) {
      c.blueprint = null
      return ok
    }
    if (!get) c.blueprint = body.blueprint
    if (c.blueprint === null) fail(404, '暂无计划。')
    return { blueprint: c.blueprint || blueprint(c), updated_at: now() }
  }
  if (entity === 'api-keys') {
    if (get) return db.keys
    if (del) {
      db.keys = remove(db.keys, id)
      return ok
    }
    if (action === 'activate') {
      byId(db.keys, id).is_active = true
      return ok
    }
    fail(400, '离线预览不接收模型密钥。')
  }
  if (entity === 'invites') {
    if (get) return db.invites
    if (del) {
      db.invites = remove(db.invites, id)
      return ok
    }
    const entry = {
      id: randomUUID(),
      code: 'DEMO-' + randomUUID().slice(0, 6),
      max_uses: body.max_uses,
      note: body.note,
      use_count: 0,
      created_at: now(),
    }
    db.invites.unshift(entry)
    return entry
  }
  if (entity === 'credit-orders') {
    if (get) return filtered(db.orders)
    const entry = byId(db.orders, id)
    if (entry.status === 'pending') {
      db.record(entry.credits_amount, 'purchase', '样例订单', entry.id)
      Object.assign(entry, { status: 'paid', paid_at: now() })
    }
    return entry
  }
  if (entity === 'feedback') {
    if (id === 'ai-summary')
      return {
        summary: '样例分析 · 优先缩短从复习计划到开始练习的操作路径。',
        feedback_count: db.feedback.length,
        analyzed_at: now(),
      }
    if (get) return filtered(db.feedback)
    const entry = byId(db.feedback, id)
    if (!entry.awarded && body.status === 'adopted') {
      entry.awarded = true
      db.record(1, 'feedback_adopted')
    }
    return Object.assign(entry, { status: body.status })
  }
  fail(404, '该后台操作未包含在样例中。')
}
