import { loginRoute } from '../return-route'
import { clearSession, getToken, sessionKey } from '../session'
import { ApiError, fetchResponse, responseError } from './transport'
import { renew } from './renew'
export { ApiError, errorMessage } from './transport'

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8005').replace(/\/$/, '')
export const apiUrl = (path: string) => API_URL + path

function expire(token: string | null, key: string | null) {
  if (typeof window !== 'undefined' && token === getToken() && key === sessionKey()) {
    clearSession()
    if (location.pathname !== '/login') location.replace(loginRoute())
  }
}

/**
 * Protected endpoints reject unauthorized calls before executing a handler.
 * Refresh only on a 401, never replaying on a network error or a 5xx.
 * Explicit tokens (new login validation) are independent from the active session.
 */
export async function request(url: string, init: RequestInit = {}, redirect401 = true) {
  const headers = new Headers(init.headers)
  const publicAuth =
    url.startsWith(apiUrl('/auth/')) && url !== apiUrl('/auth/me') && url !== apiUrl('/auth/logout')
  const attached = !publicAuth && !headers.has('Authorization')
  let token = attached ? getToken() : null
  const key = token ? sessionKey() : null
  if (token) headers.set('Authorization', 'Bearer ' + token)
  if (typeof init.body === 'string' && !headers.has('Content-Type'))
    headers.set('Content-Type', 'application/json')

  let response = await fetchResponse(url, { ...init, headers })
  if (
    response.status === 401 &&
    token &&
    key &&
    url !== apiUrl('/auth/logout') &&
    !(typeof ReadableStream !== 'undefined' && init.body instanceof ReadableStream)
  ) {
    try {
      const refreshed = await renew(key, token, apiUrl('/auth/refresh'))
      if (refreshed) {
        if (key !== sessionKey() || refreshed !== getToken())
          throw new ApiError(409, { detail: 'SESSION_CHANGED' })
        init.signal?.throwIfAborted()
        token = refreshed
        headers.set('Authorization', 'Bearer ' + token)
        response = await fetchResponse(url, { ...init, headers })
      }
    } catch (error) {
      if (
        redirect401 &&
        error instanceof ApiError &&
        (error.status === 401 || error.code === 'INVITE_REQUIRED')
      )
        expire(token, key)
      throw error
    }
  }
  if (response.ok) return response
  if (response.status === 401 && redirect401 && attached) expire(token, key)
  throw await responseError(response)
}

async function json<T>(url: string, init: RequestInit, redirect401: boolean): Promise<T> {
  const response = await request(url, init, redirect401)
  if (response.status === 204) return undefined as T
  return response.json()
}

export function req<T>(path: string, options: RequestInit = {}, redirect401 = true) {
  return json<T>(apiUrl(path), options, redirect401)
}

export function nextReq<T>(path: string, options: RequestInit = {}) {
  return json<T>(path, options, false)
}
