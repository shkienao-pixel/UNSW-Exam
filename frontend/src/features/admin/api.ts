import { API_URL, ApiError } from '@/lib/http/client'
import type { Artifact } from '@/lib/types'
import type { Lang } from '@/lib/i18n'

export interface Course {
  id: string
  code: string
  name: string
  exam_date?: string | null
  created_at: string
}
export interface Material extends Artifact {
  extraction_status?: 'extracting' | 'done' | 'failed' | null
}
export const idPart = (id: string | number) => encodeURIComponent(String(id))
export const formatDate = (value: string | null | undefined, lang: Lang, short = false) => {
  if (!value || !Number.isFinite(new Date(value).getTime())) return '—'
  return new Date(value).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-AU', {
    dateStyle: 'medium',
    timeStyle: short ? undefined : 'short',
  })
}
export type AdminClient = ReturnType<typeof createAdminClient>
/** The admin secret is ephemeral and can only be sent to the configured backend. */
export function createAdminClient(secret: string) {
  async function send<T>(
    method: string,
    path: string,
    payload?: unknown,
    expectedEmail?: string,
    signal?: AbortSignal,
  ): Promise<T> {
    const headers = new Headers({ 'X-Admin-Secret': secret })
    if (expectedEmail) headers.set('X-Expected-Email', encodeURIComponent(expectedEmail))
    let body: BodyInit | undefined
    if (payload instanceof FormData) body = payload
    else if (payload !== undefined) {
      body = JSON.stringify(payload)
      headers.set('Content-Type', 'application/json')
    }
    const response = await fetch(API_URL + path, {
      method,
      headers,
      body,
      signal,
      cache: 'no-store',
      redirect: 'error',
    })
    if (response.status === 204) return undefined as T
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new ApiError(response.status, data ?? { detail: response.statusText })
    if (data === null || data.ok === false) throw new Error(data?.detail || 'No confirmation from the server')
    return data as T
  }
  return {
    translate: (texts: string[], target_lang: Lang, signal: AbortSignal) =>
      send<{ translations?: unknown }>(
        'POST',
        '/admin/questions/translate',
        { texts, target_lang },
        undefined,
        signal,
      ),
    get: <T>(path: string) => send<T>('GET', path),
    post: <T>(path: string, data?: unknown) => send<T>('POST', path, data),
    patch: <T>(path: string, data?: unknown) => send<T>('PATCH', path, data),
    put: <T>(path: string, data: unknown) => send<T>('PUT', path, data),
    remove: <T>(path: string) => send<T>('DELETE', path),
    removeUser: (id: string, email: string) =>
      send<{ ok: boolean; id: string; balance_cleared?: boolean }>(
        'DELETE',
        '/admin/users/' + idPart(id),
        undefined,
        email,
      ),
    courses: async () => {
      const result = await send<Course[]>('GET', '/admin/courses')
      if (!Array.isArray(result)) throw new Error('Invalid course list')
      return result
    },
    examDate: async (courseId: string, exam_date: string | null) => {
      const path = '/admin/courses/' + idPart(courseId)
      try {
        return await send<Course>('POST', path + '/exam-date', { exam_date })
      } catch (e) {
        if (!unsupported(e)) throw e
      }
      try {
        return await send<Course>('PATCH', path + '/exam-date', { exam_date })
      } catch (e) {
        if (!unsupported(e)) throw e
      }
      return send<Course>('PATCH', path, { exam_date })
    },
  }
}
function unsupported(e: unknown) {
  return e instanceof ApiError && [404, 405, 501].includes(e.status)
}
