import { getToken, rotateTokens, sessionKey, type Credentials } from '../session'
import { ApiError, fetchResponse, responseError } from './transport'

const pending = new Map<string, Promise<string | null>>()
const changed = () => new ApiError(409, { detail: 'SESSION_CHANGED' })

async function exchange(key: string, access: string, url: string) {
  if (key !== sessionKey()) throw changed()
  // A tab waiting on the lock may already have a fresh token.
  if (access !== getToken()) return getToken()
  const refresh_token = localStorage.getItem('refresh_token')
  if (!refresh_token) return null
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await fetchResponse(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token }),
      signal: controller.signal,
    })
    if (key !== sessionKey()) throw changed()
    if (access !== getToken()) return getToken()
    if (!response.ok) throw await responseError(response)
    const pair: Partial<Credentials> | null = await response.json().catch(() => null)
    if (
      !pair ||
      typeof pair.access_token !== 'string' ||
      !pair.access_token ||
      typeof pair.refresh_token !== 'string' ||
      !pair.refresh_token
    )
      throw new ApiError(502, {})
    if (key !== sessionKey()) throw changed()
    if (access !== getToken()) return getToken()
    rotateTokens({ access_token: pair.access_token, refresh_token: pair.refresh_token })
    return pair.access_token
  } catch (error) {
    if (controller.signal.aborted) throw new ApiError(504, { detail: 'timeout' })
    throw error
  } finally {
    clearTimeout(deadline)
  }
}

/** Share one exchange per sign-in, and serialize token rotation across tabs when supported. */
export function renew(key: string, access: string, url: string) {
  const underway = pending.get(key)
  if (underway) return underway
  const work = () => exchange(key, access, url)
  const request = Promise.resolve(
    typeof navigator !== 'undefined' && navigator.locks
      ? navigator.locks.request('exam-master:renew', work)
      : work()
  ).finally(() => pending.delete(key))
  pending.set(key, request)
  return request
}
