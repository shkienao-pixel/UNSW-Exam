import type { TokenResponse } from './types'

export type Role = 'user' | 'guest'
export type Credentials = Pick<TokenResponse, 'access_token' | 'refresh_token'>

export function getToken() {
  return typeof window === 'undefined' ? null : localStorage.getItem('access_token')
}

export function savedRole(): Role {
  return localStorage.getItem('user_role') === 'guest' ? 'guest' : 'user'
}

const generation = 'exam_session'

function newGeneration() {
  return crypto.getRandomValues(new Uint32Array(4)).join('-')
}

/** A new sign-in gets a new key. Token rotation preserves it for drafts and inflight work. */
export function sessionKey() {
  if (!getToken()) return null
  const existing = localStorage.getItem(generation)
  if (existing) return existing
  const id = newGeneration()
  localStorage.setItem(generation, id)
  return id
}

export function storeSession(tokens: Credentials, role: Role) {
  localStorage.setItem(generation, newGeneration())
  if (role === 'guest') localStorage.setItem('user_role', role)
  else localStorage.removeItem('user_role')
  rotateTokens(tokens)
}

export function rotateTokens(tokens: Credentials) {
  localStorage.setItem('refresh_token', tokens.refresh_token)
  localStorage.setItem('access_token', tokens.access_token)
}

export function clearSession() {
  for (const key of [generation, 'access_token', 'refresh_token', 'user_role']) localStorage.removeItem(key)
}
