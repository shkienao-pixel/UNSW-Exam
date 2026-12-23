import type { Lang } from '@/lib/i18n'
import { validTranslation } from './parts'

type Notify = () => void
type Translate = (courseId: string, texts: string[], target: Lang, signal: AbortSignal) => Promise<string[]>
type Job = {
  key: string
  courseId: string
  target: Lang
  text: string
  notify: Set<Notify>
  batch?: Batch
  failed?: boolean
}
type Batch = { jobs: Job[]; controller: AbortController }
const keyFor = (courseId: string, target: Lang, text: string) => JSON.stringify([courseId, target, text])

// A store is scoped to one authenticated session. Only mounted, revealed answers subscribe.
// Batch adjacent components, including duplicate copies of the same question in a review.
export class TranslationStore {
  private pending = new Map<string, Job>()
  private cache = new Map<string, string>()
  private scheduled = false
  constructor(private translate: Translate) {}
  read(courseId: string, target: Lang, text: string) {
    const key = keyFor(courseId, target, text)
    return this.pending.get(key)?.failed ? null : this.cache.get(key)
  }
  private enqueue() {
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => this.flush())
  }
  listen(courseId: string, target: Lang, text: string, notify: Notify) {
    const key = keyFor(courseId, target, text)
    if (this.cache.has(key)) return () => {}
    let job = this.pending.get(key)
    if (!job) {
      job = { key, courseId, target, text, notify: new Set() }
      this.pending.set(key, job)
    }
    job.notify.add(notify)
    if (!job.batch && !job.failed) this.enqueue()
    return () => {
      job.notify.delete(notify)
      if (job.notify.size || this.pending.get(key) !== job) return
      this.pending.delete(key)
      const batch = job.batch
      if (batch && !batch.jobs.some((j) => j.notify.size)) batch.controller.abort()
    }
  }
  retry(courseId: string, target: Lang, text: string) {
    const job = this.pending.get(keyFor(courseId, target, text))
    if (!job?.failed || !job.notify.size) return
    job.failed = false
    job.notify.forEach((fn) => fn())
    this.enqueue()
  }
  private flush() {
    this.scheduled = false
    const groups = new Map<string, Job[]>()
    for (const job of this.pending.values()) {
      if (job.batch || job.failed || !job.notify.size) continue
      const group = JSON.stringify([job.courseId, job.target])
      const rows = groups.get(group) ?? []
      if (
        rows.length &&
        (rows.length >= 12 || rows.reduce((n, j) => n + j.text.length, 0) + job.text.length > 6500)
      ) {
        void this.request(rows)
        groups.set(group, [job])
      } else {
        rows.push(job)
        groups.set(group, rows)
      }
    }
    for (const rows of groups.values()) void this.request(rows)
  }
  private async request(jobs: Job[]) {
    const batch: Batch = { jobs, controller: new AbortController() }
    for (const job of jobs) job.batch = batch
    const { courseId, target } = jobs[0]
    const { signal } = batch.controller
    let results: string[] = []
    try {
      const values = await this.translate(
        courseId,
        jobs.map((j) => j.text),
        target,
        signal,
      )
      if (values.length === jobs.length) results = values
    } catch {
      /* The original always remains visible. Retry only the missing translation. */
    }
    if (signal.aborted) return
    for (const [i, job] of jobs.entries()) {
      if (this.pending.get(job.key) !== job) continue
      job.batch = undefined
      const text = results[i]?.trim()
      if (text && validTranslation(text, target)) {
        this.pending.delete(job.key)
        this.cache.set(job.key, text)
        if (this.cache.size > 192) this.cache.delete(this.cache.keys().next().value!)
      } else job.failed = true
      job.notify.forEach((fn) => fn())
    }
  }
}
