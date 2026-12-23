import { durableNoteField } from '@/lib/attachments'

export type WriteState = 'idle' | 'pending' | 'saving' | 'saved' | 'error'
export type Blocks = unknown[]
export interface PageKey {
  user: string
  course?: string
  page: number
  guest: boolean
}

export function noteKey({ user, course, page, guest }: PageKey) {
  return [
    'exam',
    'notes',
    guest ? 'preview' : encodeURIComponent(user),
    course ? encodeURIComponent(course) : 'all',
    page,
  ].join(':')
}

// Both inputs are parsed JSON. A jsonb round trip can change object key order.
// Keep arrays ordered because paragraph, inline text and table positions matter.
export function sameDocument(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a))
    return Array.isArray(b) && a.length === b.length && a.every((part, i) => sameDocument(part, b[i]))
  if (Array.isArray(b)) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        sameDocument(
          durableNoteField(key, (a as Record<string, unknown>)[key]),
          durableNoteField(key, (b as Record<string, unknown>)[key]),
        ),
    )
  )
}

export function cachedNote(key: string): Blocks | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (Array.isArray(value)) return value
  } catch {}
  return null
}

export function cacheNote(key: string, blocks: Blocks | null) {
  try {
    if (blocks) sessionStorage.setItem(key, JSON.stringify(blocks, durableNoteField))
    else sessionStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}
export const maxPages = 20
export function lastPage(server: number[], key: PageKey) {
  const all = server.filter((n) => Number.isSafeInteger(n) && n >= 1 && n <= maxPages)
  for (let i = 1; i <= maxPages; i++) if (cachedNote(noteKey({ ...key, page: i }))) all.push(i)
  return Math.max(1, ...all)
}

/** Serialize writes for one immutable user/course/page. New edits never await an old snapshot. */
export class SaveQueue {
  private version = 0
  private committed = 0
  private snapshot: Blocks = []
  private flight: Promise<boolean> | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  constructor(
    private readonly write: (blocks: Blocks) => Promise<void>,
    private readonly notify: (state: WriteState, error?: unknown) => void,
    private readonly delay = 900,
  ) {}
  get dirty() {
    return this.committed < this.version
  }
  edit(blocks: Blocks) {
    this.snapshot = blocks
    this.version++
    this.notify('pending')
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), this.delay)
  }
  flush(): Promise<boolean> {
    clearTimeout(this.timer)
    if (this.flight) return this.flight
    if (!this.dirty) return Promise.resolve(true)
    this.flight = this.drain().finally(() => {
      this.flight = null
    })
    return this.flight
  }
  private async drain() {
    while (this.dirty) {
      const target = this.version
      this.notify('saving')
      try {
        await this.write(this.snapshot)
      } catch (e) {
        this.notify('error', e)
        return false
      }
      this.committed = target
    }
    clearTimeout(this.timer)
    this.notify('saved')
    return true
  }
  dispose() {
    clearTimeout(this.timer)
  }
}
