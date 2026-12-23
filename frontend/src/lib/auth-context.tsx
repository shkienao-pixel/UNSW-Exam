'use client'

import { createContext, useContext, useEffect, useState, useCallback, useRef, type ReactNode } from 'react'
import { auth } from './http/account'
import { ApiError, errorMessage } from './http/client'
import {
  clearSession,
  getToken,
  sessionKey,
  savedRole,
  storeSession,
  type Credentials,
  type Role,
} from './session'
import type { User } from './types'

interface AuthState {
  user: User | null
  role: Role
  loading: boolean
  restoreError: string
  retry: () => void
  login: (email: string, password: string, inviteCode?: string) => Promise<void>
  register: (email: string, password: string, inviteCode: string) => Promise<'otp_sent' | 'ok'>
  verify: (email: string, code: string) => Promise<void>
  guestLogin: () => Promise<void>
  logout: () => void
}

// Older API deployments omit is_guest. Only those responses need a local hint.
function sessionRole(me: User, fallback: Role): Role {
  return me.is_guest === undefined ? fallback : me.is_guest ? 'guest' : 'user'
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [role, setRole] = useState<Role>('user')
  const [loading, setLoading] = useState(true)
  const [restoreError, setRestoreError] = useState('')
  const attempt = useRef(0)
  const active = useRef<string | null>(null)

  const retry = useCallback(async () => {
    const id = ++attempt.current
    active.current = sessionKey()
    setRestoreError('')
    if (!getToken()) {
      setUser(null)
      setRole('user')
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const me = await auth.me()
      if (id === attempt.current) {
        setRole(sessionRole(me, savedRole()))
        setUser(me)
      }
    } catch (error) {
      if (id !== attempt.current) return
      if (error instanceof ApiError && (error.status === 401 || error.code === 'INVITE_REQUIRED')) {
        clearSession()
        setUser(null)
        setRole('user')
      } else setRestoreError(errorMessage(error))
    } finally {
      if (id === attempt.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void retry()
    const onSessionChange = (e: StorageEvent) => {
      if (e.key === null || (e.key === 'access_token' && active.current !== sessionKey())) void retry()
    }
    window.addEventListener('storage', onSessionChange)
    return () => {
      attempt.current++
      window.removeEventListener('storage', onSessionChange)
    }
  }, [retry])

  async function accept(tokens: Credentials, nextRole: Role = 'user') {
    const id = ++attempt.current
    // Validate the new identity before replacing a working guest session.
    const me = await auth.me(tokens.access_token)
    if (id !== attempt.current) throw new Error('会话已更改，请重试。')
    const activeRole = sessionRole(me, nextRole)
    storeSession(tokens, activeRole)
    active.current = sessionKey()
    setUser(me)
    setRole(activeRole)
    setRestoreError('')
    setLoading(false)
  }

  const value: AuthState = {
    user,
    role,
    loading,
    restoreError,
    retry,
    login: async (email, password, inviteCode) => accept(await auth.login(email, password, inviteCode)),
    guestLogin: async () => accept(await auth.guestToken(), 'guest'),
    verify: async (email, code) => accept(await auth.verifyOtp(email, code)),
    async register(email, password, inviteCode) {
      const res = await auth.register(email, password, inviteCode)
      if (res.status === 'otp_sent') return 'otp_sent'
      if (!res.access_token || !res.refresh_token) throw new Error('未收到登录凭证，请重新登录。')
      await accept({ access_token: res.access_token, refresh_token: res.refresh_token })
      return 'ok'
    },
    logout() {
      attempt.current++
      void auth.logout().catch(() => {})
      clearSession()
      setUser(null)
      setRole('user')
      location.replace('/')
    },
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth requires AuthProvider')
  return ctx
}
