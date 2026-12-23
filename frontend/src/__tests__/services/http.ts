import { afterEach, beforeEach, expect, vi } from 'vitest'
import { apiUrl } from '@/lib/http/client'

/** Exercise the real serialization and transport branches without making network calls. */
export function mockHttp() {
  const fetcher = vi.fn<typeof fetch>()
  beforeEach(() => {
    fetcher.mockReset()
    vi.stubGlobal('fetch', fetcher)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  function reply(body: unknown, status = 200) {
    fetcher.mockResolvedValueOnce(Response.json(body, { status }))
  }
  function called(path: string, method = 'GET', body?: unknown) {
    expect(fetcher).toHaveBeenCalledTimes(1)
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe(apiUrl(path))
    expect(init?.method || 'GET').toBe(method)
    if (body !== undefined) {
      expect(new Headers(init?.headers).get('content-type')).toBe('application/json')
      expect(JSON.parse(String(init?.body))).toEqual(body)
    }
    return init
  }
  return { fetcher, reply, called }
}
