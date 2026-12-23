import { ApiError } from '@/lib/http/client'
import { inspect, recover, submit, type Handle, type StartRequest, type Target } from '@/lib/http/jobs'
import { forget, fromEarlierRelease, persist, restored } from './pending'

type Outcome = Awaited<ReturnType<typeof inspect>>
export type Job = Handle & (Outcome | { status: 'submitting' | 'checking' | 'interrupted' })
export const active = (job: Job) => job.status !== 'done' && job.status !== 'failed'
export const matches = (a: Target, b: Target) => a.courseId === b.courseId && a.kind === b.kind
const waiting = (h: Handle): Job => ({ ...h, status: h.jobId ? 'pending' : 'checking' })

/** A single watcher per submission, shared across views. Presentation can unmount freely. */
export class JobQueue {
  private jobs: Job[] = []
  private listeners = new Set<() => void>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private lifetime = new AbortController()
  constructor(
    private user: string | null,
    private refresh: () => void,
  ) {}
  subscribe = (notify: () => void) => {
    this.listeners.add(notify)
    return () => {
      this.listeners.delete(notify)
    }
  }
  snapshot = () => this.jobs

  connect = () => {
    this.lifetime = new AbortController()
    if (this.user) {
      this.jobs = restored(this.user).map(waiting)
      this.notify()
      for (const h of this.jobs) this.schedule(h, 250)
    }
    return () => {
      this.lifetime.abort()
      for (const t of this.timers.values()) clearTimeout(t)
      this.timers.clear()
    }
  }

  private notify() {
    this.listeners.forEach((fn) => fn())
  }
  private put(job: Job) {
    this.jobs = [...this.jobs.filter((other) => !matches(other, job)), job]
    this.notify()
  }
  private current(id: string) {
    return !this.lifetime.signal.aborted && this.jobs.some((j) => j.requestId === id)
  }
  private later(id: string, ms: number, action: () => void) {
    clearTimeout(this.timers.get(id))
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id)
        if (this.current(id)) action()
      }, ms),
    )
  }
  private schedule(h: Handle, ms: number, failures = 0) {
    this.later(h.requestId, ms, () => void this.poll(h, failures))
  }
  dismiss = (h: Handle) => {
    clearTimeout(this.timers.get(h.requestId))
    this.timers.delete(h.requestId)
    if (this.user) forget(this.user, h)
    this.jobs = this.jobs.filter((j) => j.requestId !== h.requestId)
    this.notify()
  }
  resume = (h: Handle) => {
    if (!this.jobs.some((j) => j.requestId === h.requestId && j.status === 'interrupted')) return
    this.put(waiting(h))
    this.schedule(h, 0)
  }
  adopt = (target: Target) => {
    if (!this.user || this.jobs.some((j) => matches(j, target))) return
    const h = fromEarlierRelease(this.user, target)
    if (!h) return
    persist(this.user, h)
    this.put(waiting(h))
    this.schedule(h, 250)
  }

  async start(input: StartRequest) {
    if (!this.user || this.lifetime.signal.aborted || this.jobs.some((j) => matches(j, input) && active(j)))
      return
    // A second tab may have started the same set while this tab was open.
    const previous = restored(this.user).find((h) => matches(input, h))
    if (previous) {
      this.put(waiting(previous))
      this.schedule(previous, 250)
      return
    }
    const h: Handle = { kind: input.kind, courseId: input.courseId, requestId: crypto.randomUUID() }
    persist(this.user, h)
    this.put({ ...h, status: 'submitting' })
    const signal = this.lifetime.signal
    try {
      const receipt = await submit(input, h, AbortSignal.any([signal, AbortSignal.timeout(30000)]))
      if (signal.aborted || !this.current(h.requestId)) return
      persist(this.user, receipt)
      this.put(waiting(receipt))
      this.schedule(receipt, 1000)
    } catch (error) {
      if (signal.aborted || !this.current(h.requestId)) return
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408) {
        this.dismiss(h)
        throw error
      }
      // A timeout is not proof of failure. Only query the receipt, never retry a charge.
      this.put(waiting(h))
      this.schedule(h, 500)
    }
  }

  private async poll(initial: Handle, failures: number) {
    if (!this.user) return
    let h = initial
    const signal = this.lifetime.signal
    const valid = () => !signal.aborted && this.current(h.requestId)
    try {
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(20000)])
      if (!h.jobId) {
        h = await recover(h, requestSignal)
        if (!valid()) return
        persist(this.user, h)
        this.put(waiting(h))
        if (h.kind === 'classroom') this.refresh()
      }
      const status = await inspect(h, requestSignal)
      if (!valid()) return
      this.put({ ...h, ...status })
      if (status.status === 'pending') {
        // Share the polling budget across sets. Allow time for reading, grading and saving notes.
        const pending = this.jobs.filter(
          (job) => job.status === 'pending' || job.status === 'checking',
        ).length
        this.schedule(h, 2000 * Math.max(1, pending))
      } else {
        forget(this.user, h)
        this.refresh()
        this.later(h.requestId, status.status === 'done' ? 12000 : 25000, () => this.dismiss(h))
      }
    } catch {
      if (!valid()) return
      if (failures < 2) this.schedule(h, 1000 * (failures + 1), failures + 1)
      else this.put({ ...h, status: 'interrupted' })
    }
  }
}
