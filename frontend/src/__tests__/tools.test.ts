import { expect, it, vi } from 'vitest'
import { SaveQueue, noteKey, sameDocument } from '@/features/notes/saveQueue'
import { contextFor, type Message } from '@/features/ask/history'
import { fit } from '@/features/windows/placement'

it('coalesces edits made during a save without marking the later revision saved', async () => {
  const writes: unknown[][] = []
  let resume!: () => void
  const blocked = new Promise<void>((done) => {
    resume = done
  })
  const changes: string[] = []
  const queue = new SaveQueue(
    async (data) => {
      writes.push(data)
      await blocked
    },
    (s) => changes.push(s),
  )
  queue.edit(['A'])
  const saved = queue.flush()
  queue.edit(['B'])
  queue.edit(['C'])
  expect(queue.dirty).toBe(true)
  expect(changes).not.toContain('saved')
  expect(queue.flush()).toBe(saved)
  resume()
  expect(await saved).toBe(true)
  expect(writes).toEqual([['A'], ['C']])
  expect(queue.dirty).toBe(false)
  expect(changes.at(-1)).toBe('saved')
})
it('a failed page save remains dirty and can be retried with the latest text', async () => {
  const write = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
  const queue = new SaveQueue(write, () => {})
  expect(await queue.flush()).toBe(true)
  expect(write).not.toHaveBeenCalled()
  queue.edit(['Draft'])
  expect(await queue.flush()).toBe(false)
  expect(queue.dirty).toBe(true)
  queue.edit(['Edited again'])
  expect(await queue.flush()).toBe(true)
  expect(write.mock.calls[1][0]).toEqual(['Edited again'])
})
it('separates draft recovery across courses, pages and identities', () => {
  const base = { user: 'u', page: 1, course: 'c', guest: false }
  expect(
    new Set(
      [
        base,
        { ...base, page: 2 },
        { ...base, course: 'z' },
        { ...base, user: 'other' },
        { ...base, guest: true },
      ].map(noteKey),
    ).size,
  ).toBe(5)
})
it('includes only completed pairs in the model context', () => {
  const item = (role: Message['role'], state?: Message['state']): Message => ({
    role,
    state,
    id: 'm',
    content: 'x',
  })
  expect(contextFor([item('user'), item('assistant', 'failed'), item('user'), item('assistant')])).toEqual([
    { role: 'user', content: 'x' },
    { role: 'assistant', content: 'x' },
  ])
})
it('forces old window positions and sizes back into visible bounds', () => {
  expect(fit({ x: 9999, y: -1, w: 1900, h: 500 }, 940, 800)).toEqual({ x: 10, y: 10, w: 920, h: 500 })
})

it('recognizes a committed BlockNote draft after jsonb reorders object keys', () => {
  const a = [{ type: 'p', content: [{ text: '课', styles: { bold: true, color: 'red' } }, { text: 'B' }] }]
  const b = [{ content: [{ styles: { color: 'red', bold: true }, text: '课' }, { text: 'B' }], type: 'p' }]
  expect(sameDocument(a, b)).toBe(true)
  expect(sameDocument(a, [{ ...b[0], content: [...b[0].content].reverse() }])).toBe(false)
  expect(sameDocument(a, [{ ...b[0], id: 'other' }])).toBe(false)
  expect(sameDocument([], {})).toBe(false)
  expect(sameDocument([{ text: null }], [{ text: '' }])).toBe(false)
  expect(sameDocument([{ text: 'old' }], [{ text: 'new' }])).toBe(false)
})
