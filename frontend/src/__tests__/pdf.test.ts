import { afterEach, expect, it, vi } from 'vitest'
import {
  openPdf,
  positionKey,
  savedPage,
  rememberPage,
  readInside,
  pageScale,
} from '@/features/resources/pdf'

afterEach(() => vi.unstubAllGlobals())

it('uses in-app reading for our files and keeps an embed option for external sites', () => {
  const base = 'https://study.example'
  expect(readInside(base + '/lab.pdf', base)).toBe(true)
  expect(readInside('https://storage.invalid/storage/v1/object/sign/files/a?token=abc', base)).toBe(true)
  expect(readInside('https://storage.invalid/storage/v1/object/public/bucket/b', base)).toBe(true)
  expect(readInside('https://study.example.invalid/page', base)).toBe(false)
})

it('keeps only confirmed page numbers in the current tab, per account, course and document', () => {
  const f = {
    id: 7,
    course_id: 'vision',
    storage_url: 'https://storage.invalid/7.pdf?token=signed',
    file_name: 'exam.pdf',
  }
  const key = positionKey('a', f)!
  const saved = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    setItem: (k: string, v: string) => saved.set(k, v),
    getItem: (k: string) => saved.get(k),
    removeItem: (k: string) => saved.delete(k),
  })
  rememberPage(key, 3)
  expect(saved.get(key)).toBe('3')
  expect(key).not.toMatch(/exam\.pdf|signed|storage/)
  expect(savedPage(key, 12)).toBe(3)
  for (const other of [
    positionKey('b', f),
    positionKey('a', { ...f, course_id: 'ml' }),
    positionKey('a', { ...f, id: 8 }),
    positionKey(undefined, f),
  ]) {
    expect(savedPage(other, 12)).toBe(1)
  }
  expect(savedPage(key, 2)).toBe(1)
  saved.set(key, '1.5')
  expect(savedPage(key, 15)).toBe(1)
  rememberPage(key, 1)
  expect(saved.size).toBe(0)
  vi.stubGlobal('sessionStorage', undefined)
  expect(() => rememberPage(key, 3)).not.toThrow()
  expect(savedPage(key, 12)).toBe(1)
})

it('fits narrow phones and caps backing pixels when zooming large diagrams', () => {
  const base = { width: 595, height: 842 }
  const fit = pageScale(270, 300, base, 100, 3)
  expect(fit.scale * base.width).toBeCloseTo(270)
  for (const page of [base, { width: 18000, height: 650 }, { width: 600, height: 18500 }]) {
    const { scale, pixels } = pageScale(4000, 1600, page, 250, 3)
    expect(pixels).toBeGreaterThan(0)
    expect(Math.max(page.width, page.height) * scale * pixels).toBeLessThanOrEqual(4096.01)
    expect(page.width * page.height * (scale * pixels) ** 2).toBeLessThanOrEqual(6000000.01)
  }
})

const read = (response: Response) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response),
  )
  return openPdf('https://files.invalid/notes.pdf', new AbortController().signal, () => {})
}
it('does not forward credentials and leaves HTML materials to the original viewer', async () => {
  await expect(
    read(new Response('<h1>Demo</h1>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })),
  ).resolves.toBeNull()
  expect(fetch).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' }),
  )
})
it('rejects failed, malformed and oversized documents before loading the PDF worker', async () => {
  await expect(read(new Response(null, { status: 403 }))).rejects.toThrow('unavailable')
  await expect(
    read(new Response('Bad data', { headers: { 'Content-Type': 'application/pdf' } })),
  ).rejects.toThrow('Not a PDF')
  await expect(
    read(new Response('x', { headers: { 'Content-Type': 'application/pdf', 'Content-Length': '52428801' } })),
  ).rejects.toThrow('Large document')
})
it('also limits a streamed response with no advertised length', async () => {
  const cancel = vi.fn()
  const part = new Uint8Array(1024 * 1024)
  const stream = new ReadableStream({
    pull(c) {
      c.enqueue(part)
    },
    cancel,
  })
  await expect(read(new Response(stream))).rejects.toThrow('Large document')
  expect(cancel).toHaveBeenCalledOnce()
})
