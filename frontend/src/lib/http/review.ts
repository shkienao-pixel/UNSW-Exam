import { req, nextReq } from './client'
import type {
  ReviewSettings,
  ReviewNodeProgress,
  ReviewNodeUpdate,
  TodayPlanResult,
  FlashcardMistake,
} from '../types'

export const planner = {
  getPlan: (courseId: string) => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    return req<import('../types').PlannerPlan>(
      '/courses/' + encodeURIComponent(courseId) + '/planner?time_zone=' + encodeURIComponent(zone),
    )
  },
  toggle: (courseId: string, item_type: 'kp' | 'paper', item_id: string, done: boolean) =>
    req<{ ok: boolean }>(`/courses/${courseId}/planner/toggle`, {
      method: 'POST',
      body: JSON.stringify({ item_type, item_id, done }),
    }),
}

export const review = {
  getSettings: (courseId: string) =>
    nextReq<ReviewSettings>(`/api/review/settings?courseId=${encodeURIComponent(courseId)}`),
  saveSettings: (courseId: string, reviewStartAt: string | null, examAt: string | null) =>
    nextReq<ReviewSettings>('/api/review/settings', {
      method: 'POST',
      body: JSON.stringify({ course_id: courseId, review_start_at: reviewStartAt, exam_at: examAt }),
    }),
  getProgress: (courseId: string) =>
    nextReq<ReviewNodeProgress[]>(`/api/review/progress?courseId=${encodeURIComponent(courseId)}`),
  saveProgress: (courseId: string, updates: ReviewNodeUpdate[]) =>
    nextReq<{ ok: boolean; updated: number }>('/api/review/progress', {
      method: 'POST',
      body: JSON.stringify({ course_id: courseId, updates }),
    }),
  getTodayPlan: (
    courseId: string,
    outlineNodes: Array<{
      node_id: string
      title: string
      level: number
      done: boolean
      priority?: string | null
      estimate_minutes?: number | null
      status?: string | null
    }>,
    budgetMinutes = 60,
    allowSpacing = true,
  ) =>
    nextReq<TodayPlanResult>('/api/review/today-plan', {
      method: 'POST',
      body: JSON.stringify({
        course_id: courseId,
        outline_nodes: outlineNodes,
        budget_minutes: budgetMinutes,
        allow_spacing: allowSpacing,
      }),
    }),
}

export function reviewCount(courseId: string) {
  return req<{ active: number }>('/courses/' + encodeURIComponent(courseId) + '/review-count')
}

export const flashcardMistakes = {
  add: (
    courseId: string,
    body: {
      output_id: number
      card_index: number
      card_front: string
      card_back: string
      card_type: string
    },
  ) =>
    req<FlashcardMistake>(`/courses/${courseId}/flashcard-mistakes`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  list: (courseId: string, status?: string) => {
    const qs = status && status !== 'all' ? `?status=${status}` : ''
    return req<FlashcardMistake[]>(`/courses/${courseId}/flashcard-mistakes${qs}`)
  },

  listAll: (status?: string) => {
    const qs = status && status !== 'all' ? `?status=${status}` : ''
    return req<FlashcardMistake[]>(`/flashcard-mistakes${qs}`)
  },

  update: (courseId: string, id: number, mistakeStatus: 'active' | 'mastered') =>
    req<{ ok: boolean }>(`/courses/${courseId}/flashcard-mistakes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ mistake_status: mistakeStatus }),
    }),

  delete: (courseId: string, id: number) =>
    req<{ ok: boolean }>(`/courses/${courseId}/flashcard-mistakes/${id}`, {
      method: 'DELETE',
    }),
}

export const notes = {
  uploadImage: (file: File) => {
    const data = new FormData()
    data.append('image', file)
    return req<{ url: string }>('/notes/block/upload', { method: 'POST', body: data })
  },
  getBlock: (courseId?: string, page = 1) => {
    const params = new URLSearchParams()
    if (courseId) params.set('course_id', courseId)
    if (page !== 1) params.set('page', String(page))
    const qs = params.toString() ? `?${params}` : ''
    return req<{ content: unknown[] }>(`/notes/block${qs}`)
  },
  getPages: (courseId?: string) => {
    const qs = courseId ? `?course_id=${encodeURIComponent(courseId)}` : ''
    return req<{ pages: number[] }>(`/notes/block/pages${qs}`)
  },
  saveBlock: (content: unknown[], courseId?: string, page = 1) =>
    req<{ ok: boolean }>('/notes/block', {
      method: 'PUT',
      body: JSON.stringify({ content, course_id: courseId ?? null, page }),
    }),
}
