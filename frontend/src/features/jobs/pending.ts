import { validId, type Handle, type Target } from '@/lib/http/jobs'

const kinds = new Set(['quiz', 'flashcards', 'exam_mock', 'classroom'])
const prefix = (user: string) => 'exam:pending:2:' + user + ':'
const key = (user: string, h: Target) => prefix(user) + h.kind + ':' + h.courseId
const decode = (raw: string | null): Handle | null => {
  if (!raw) return null
  try {
    const h = JSON.parse(raw)
    if (
      !h ||
      !kinds.has(h.kind) ||
      !validId(h.courseId) ||
      !validId(h.requestId) ||
      (h.jobId != null && !validId(h.jobId)) ||
      (h.sessionId != null && !validId(h.sessionId))
    )
      return null
    return {
      courseId: h.courseId,
      kind: h.kind,
      requestId: h.requestId,
      jobId: h.jobId,
      sessionId: h.sessionId,
    }
  } catch {
    return null
  }
}

/** Never persist prompts, source selections, generated content or error details. */
export function restored(user: string) {
  const jobs: Handle[] = []
  try {
    for (let n = 0; n < localStorage.length; n++) {
      const k = localStorage.key(n)
      if (!k?.startsWith(prefix(user))) continue
      const h = decode(localStorage.getItem(k))
      if (h && k === key(user, h)) jobs.push(h)
    }
  } catch {
    /* Private browsing may deny storage. */
  }
  return jobs
}

export function persist(user: string, h: Handle) {
  try {
    const { courseId, kind, requestId, jobId, sessionId } = h
    localStorage.setItem(key(user, h), JSON.stringify({ courseId, kind, requestId, jobId, sessionId }))
  } catch {}
}

function legacy(target: Target) {
  if (target.kind === 'exam_mock') return { storage: localStorage, name: 'mock_gen_' + target.courseId }
  if (target.kind === 'classroom')
    return { storage: sessionStorage, name: 'classroom_job_' + target.courseId }
}
function oldHandle(raw: string | null, target: Target) {
  if (!raw) return
  if (target.kind === 'classroom' && validId(raw)) return { jobId: raw }
  try {
    const { jobId, sessionId } = JSON.parse(raw)
    if (validId(jobId) && (target.kind !== 'exam_mock' || validId(sessionId))) return { jobId, sessionId }
  } catch {}
}

/** Older releases stored individual jobs. The API checks ownership before any result is shown. */
export function fromEarlierRelease(user: string, target: Target): Handle | undefined {
  try {
    const old = legacy(target)
    if (!old) return
    for (const k of [old.name + ':' + user, old.name]) {
      const receipt = oldHandle(old.storage.getItem(k), target)
      if (receipt) return { ...target, ...receipt, requestId: crypto.randomUUID() }
    }
  } catch {}
}
export function forget(user: string, h: Handle) {
  try {
    const k = key(user, h)
    if (decode(localStorage.getItem(k))?.requestId === h.requestId) localStorage.removeItem(k)
    const old = legacy(h)
    if (!old || !h.jobId) return
    for (const k of [old.name + ':' + user, old.name]) {
      if (oldHandle(old.storage.getItem(k), h)?.jobId === h.jobId) old.storage.removeItem(k)
    }
  } catch {}
}
