import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest'
import { req } from '@/lib/http/client'
import { auth } from '@/lib/http/account'
import { storeSession, sessionKey, getToken, clearSession } from '@/lib/session'
import { returnRoute } from '@/lib/return-route'
const old = { access_token: 'original', refresh_token: 'refresh-1' }
const fresh = { access_token: 'renewed', refresh_token: 'refresh-2' }
const denied = () => Response.json({ detail: 'Invalid or expired token' }, { status: 401 })
const go = vi.fn()
function mockBrowser() {
  const state = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => state.get(k) ?? null,
    setItem: (k: string, v: string) => state.set(k, v),
    removeItem: (k: string) => state.delete(k),
  })
  vi.stubGlobal('window', {})
  vi.stubGlobal('location', { pathname: '/dashboard', search: '', replace: go })
  storeSession(old, 'user')
}
beforeEach(() => {
  go.mockClear()
  mockBrowser()
})
afterEach(() => vi.unstubAllGlobals())

describe('session renewal', () => {
  it('coalesces unauthorized requests and replays once with the rotated pair, preserving draft identity', async () => {
    const identity = sessionKey()
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, options: RequestInit) => {
        calls.push(url)
        if (url.endsWith('/auth/refresh')) {
          expect(options.headers).not.toHaveProperty('Authorization')
          expect(JSON.parse(String(options.body))).toEqual({ refresh_token: old.refresh_token })
          return Response.json(fresh)
        }
        return new Headers(options.headers).get('Authorization') === 'Bearer renewed'
          ? Response.json({ ok: true })
          : denied()
      }),
    )
    const responses = await Promise.all([
      req('/courses'),
      req('/credits/balance'),
      req('/notes/block', { method: 'PUT', body: '{}' }),
    ])
    expect(responses).toEqual([{ ok: true }, { ok: true }, { ok: true }])
    expect(calls.filter((x) => x.endsWith('/auth/refresh'))).toHaveLength(1)
    expect(getToken()).toBe(fresh.access_token)
    expect(localStorage.getItem('refresh_token')).toBe(fresh.refresh_token)
    expect(sessionKey()).toBe(identity)
    expect(go).not.toHaveBeenCalled()
  })
  it('does not use the active guest session to validate a new login', async () => {
    const send = vi.fn(async () => denied())
    vi.stubGlobal('fetch', send)
    await expect(auth.login('mail@example.test', 'invalid')).rejects.toMatchObject({ status: 401 })
    await expect(auth.me('new-sign-in')).rejects.toMatchObject({ status: 401 })
    expect(send).toHaveBeenCalledTimes(2)
    expect(getToken()).toBe(old.access_token)
    expect(go).not.toHaveBeenCalled()
  })
  it.each([false, true])(
    'never resurrects, replaces or replays across a sign-out (switch %s)',
    async (switchAccounts) => {
      const send = vi
        .fn()
        .mockResolvedValueOnce(denied())
        .mockImplementationOnce(async () => {
          clearSession()
          if (switchAccounts) storeSession({ access_token: 'someone-else', refresh_token: 'other' }, 'user')
          return Response.json(fresh)
        })
      vi.stubGlobal('fetch', send)
      await expect(req('/notes/block', { method: 'PUT', body: '{}' })).rejects.toMatchObject({ status: 409 })
      expect(send).toHaveBeenCalledTimes(2)
      expect(getToken()).toBe(switchAccounts ? 'someone-else' : null)
      expect(go).not.toHaveBeenCalled()
    },
  )
  it.each([401, 503, 502])('clears the stale session only on definitive denial (%s)', async (status) => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(denied())
      .mockResolvedValueOnce(status === 502 ? Response.json({}) : Response.json({}, { status }))
    vi.stubGlobal('fetch', send)
    await expect(req('/notes/block')).rejects.toMatchObject({ status })
    expect(getToken()).toBe(status === 401 ? null : old.access_token)
    expect(go).toHaveBeenCalledTimes(status === 401 ? 1 : 0)
  })
  it('does not replay a charge on 5xx even when a refresh token exists', async () => {
    const send = vi.fn().mockResolvedValueOnce(Response.json({}, { status: 503 }))
    vi.stubGlobal('fetch', send)
    await expect(req('/credits/checkout', { method: 'POST' })).rejects.toMatchObject({ status: 503 })
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('stops on a second 401', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(denied())
      .mockResolvedValueOnce(Response.json(fresh))
      .mockResolvedValueOnce(denied())
    vi.stubGlobal('fetch', send)
    await expect(req('/courses')).rejects.toMatchObject({ status: 401 })
    expect(send).toHaveBeenCalledTimes(3)
    expect(getToken()).toBeNull()
    expect(go).toHaveBeenCalledWith('/login')
  })
})

it('returns only to specific workspaces without carrying sensitive query fields', () => {
  expect(returnRoute('/courses/vision?view=quiz&mode=practice&token=private')).toBe(
    '/courses/vision?view=quiz&mode=practice',
  )
  expect(returnRoute('/credits?session_id=receipt')).toBe('/credits')
  for (const target of [
    'https://example.org',
    '//example.org',
    '/admin',
    '/courses/../admin',
    '/courses/user%2Fother',
    'javascript:void(0)',
    null,
  ])
    expect(returnRoute(target)).toBe('/dashboard')
})
