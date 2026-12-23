import { describe, expect, it, vi, afterEach } from 'vitest'
import { readEvents } from '@/lib/http/events'
import { request, req } from '@/lib/http/client'
import { reviewRoute } from '@/app/api/review/proxy'
import { NextRequest } from 'next/server'

async function collect(text: string) {
  const feed = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of new TextEncoder().encode(text)) controller.enqueue(new Uint8Array([byte]))
      controller.close()
    },
  })
  const events = []
  for await (const event of readEvents(new Response(feed))) events.push(event)
  return events
}

afterEach(() => vi.unstubAllGlobals())

describe('HTTP boundaries', () => {
  it('keeps UTF-8 boundaries, skips heartbeats and delivers the final event without a newline', async () => {
    const events = await collect(
      ': ping\r\ndata: {"type":"token","text":"大学"}\r\ndata:{"type":"done","answer":"大学"}',
    )
    expect(events).toEqual([
      { type: 'token', text: '大学' },
      { type: 'done', answer: '大学' },
    ])
  })
  it('rejects an incomplete answer instead of reporting success', async () => {
    await expect(collect('data: {"type":"token","text":"a"}\n')).rejects.toThrow('中断')
  })
  it('exposes both credit values', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ detail: 'Insufficient', balance: 12, required: 50 }, { status: 402 }),
        ),
    )
    await expect(req('/charge')).rejects.toMatchObject({
      status: 402,
      code: 'INSUFFICIENT_CREDITS',
      balance: 12,
      required: 50,
    })
  })
  it('leaves multipart boundaries to fetch and accepts empty responses', async () => {
    const post = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', post)
    await expect(req('/upload', { method: 'POST', body: new FormData() })).resolves.toBeUndefined()
    expect(post.mock.calls[0][1].headers.has('content-type')).toBe(false)
  })
  it('preserves cancellation', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('Stopped', 'AbortError')))
    await expect(request('/stream')).rejects.toMatchObject({ name: 'AbortError' })
  })
  it('keeps the review proxy scoped to one course and relays errors', async () => {
    const send = vi.fn().mockResolvedValue(Response.json({ detail: 'Forbidden' }, { status: 403 }))
    vi.stubGlobal('fetch', send)
    const get = reviewRoute('settings')
    expect((await get(new NextRequest('http://localhost/'))).status).toBe(401)
    expect(send).not.toHaveBeenCalled()
    const result = await get(
      new NextRequest('http://localhost/?courseId=x%26y', { headers: { Authorization: 'Bearer test' } }),
    )
    expect(result.status).toBe(403)
    expect(send.mock.calls[0][0].search).toBe('?course_id=x%26y')
  })
})
