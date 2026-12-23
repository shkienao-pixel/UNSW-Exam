import { req } from './client'
import type { TokenResponse, User } from '../types'

export const auth = {
  register: (email: string, password: string, invite_code: string) =>
    req<{
      status: string
      email?: string
      access_token?: string
      refresh_token?: string
      expires_in?: number
    }>('/auth/register', { method: 'POST', body: JSON.stringify({ email, password, invite_code }) }, false),
  verifyOtp: (email: string, token: string) =>
    req<TokenResponse>('/auth/verify-otp', { method: 'POST', body: JSON.stringify({ email, token }) }, false),
  resendOtp: (email: string) =>
    req<{ ok: boolean }>('/auth/resend-otp', { method: 'POST', body: JSON.stringify({ email }) }, false),
  requestReset: (email: string) =>
    req<{ message: string }>(
      '/auth/request-reset',
      { method: 'POST', body: JSON.stringify({ email }) },
      false,
    ),
  resetPassword: (access_token: string, new_password: string) =>
    req<{ message: string }>(
      '/auth/reset-password',
      { method: 'POST', body: JSON.stringify({ access_token, new_password }) },
      false,
    ),
  login: (email: string, password: string, invite_code?: string) =>
    req<TokenResponse>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify({ email, password, invite_code }) },
      false,
    ),
  guestToken: () => req<TokenResponse>('/auth/guest-token', { method: 'POST' }, false),
  logout: () => req('/auth/logout', { method: 'POST' }),
  me: (token?: string) =>
    req<User>('/auth/me', token ? { headers: { Authorization: 'Bearer ' + token } } : {}, false),
}

export const feedback = {
  submit: (content: string, page_url: string) =>
    req<{ ok: boolean; id: string }>('/feedback', {
      method: 'POST',
      body: JSON.stringify({ content, page_url }),
    }),
}

export const credits = {
  balance: () => req<{ balance: number }>('/credits/balance'),
  transactions: () =>
    req<
      {
        id: string
        amount: number
        type: string
        ref_id?: string | null
        note: string | null
        created_at: string
      }[]
    >('/credits/transactions'),
  checkout: (successUrl: string, cancelUrl: string, pkg: '1000' | '3000' | '7000' = '1000') =>
    req<{ checkout_url: string; session_id: string }>('/credits/checkout', {
      method: 'POST',
      body: JSON.stringify({ package: pkg, success_url: successUrl, cancel_url: cancelUrl }),
    }),
}
