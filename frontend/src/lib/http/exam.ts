import { req } from './client'
import type {
  ExamQuestion,
  PastExamFile,
  MockSession,
  GradeResult,
  ExamQuestionsResponse,
  StoredMistake,
} from '../types'

export const exam = {
  listPastExams: (courseId: string) => req<PastExamFile[]>(`/courses/${courseId}/exam/past-exams`),

  unlockPastExam: (courseId: string, artifactId: number) =>
    req<{ ok: boolean; newly_unlocked: boolean }>(`/courses/${courseId}/exam/past/${artifactId}/unlock`, {
      method: 'POST',
    }),

  getQuestions: (courseId: string, params: { artifact_id?: number; mock_session_id?: string }) => {
    const qs = new URLSearchParams()
    if (params.artifact_id != null) qs.set('artifact_id', String(params.artifact_id))
    if (params.mock_session_id) qs.set('mock_session_id', params.mock_session_id)
    return req<ExamQuestionsResponse>(`/courses/${courseId}/exam/questions?${qs}`)
  },

  /** Upload a base64 answer image, returns a temporary, owner-scoped URL. */
  uploadAnswerImage: (courseId: string, data: string, mimeType: string) =>
    req<{ url: string }>(`/courses/${courseId}/exam/answer-image`, {
      method: 'POST',
      body: JSON.stringify({ data, mime_type: mimeType }),
    }),

  listMockSessions: (courseId: string) => req<MockSession[]>(`/courses/${courseId}/exam/mock/sessions`),

  getSubmission: (courseId: string, requestId: string, signal?: AbortSignal) =>
    req<{ status: 'done'; results: GradeResult[] } | { status: 'pending' | 'expired' }>(
      '/courses/' + courseId + '/exam/submissions/' + requestId,
      { signal },
    ),
  submitAnswers: (
    courseId: string,
    answers: { question_id: number; user_answer: string }[],
    requestId: string,
  ) =>
    req<{ results: GradeResult[] }>(`/courses/${courseId}/exam/submit`, {
      method: 'POST',
      headers: { 'Idempotency-Key': requestId },
      body: JSON.stringify({ answers }),
    }),

  toggleFavorite: (courseId: string, questionId: number) =>
    req<{ is_favorite: boolean }>(`/courses/${courseId}/exam/favorites/${questionId}`, { method: 'POST' }),

  listCourseFavorites: (courseId: string) => req<ExamQuestion[]>(`/courses/${courseId}/exam/favorites`),

  listAllFavorites: () => req<ExamQuestion[]>('/exam/favorites'),

  listMistakes: (courseId: string) => req<StoredMistake[]>(`/courses/${courseId}/exam/mistakes`),

  listAllMistakes: () => req<StoredMistake[]>('/exam/mistakes'),

  masterMistake: (questionId: number) =>
    req<{ ok: boolean }>(`/exam/mistakes/${questionId}/master`, { method: 'PATCH' }),

  deleteMistake: (questionId: number) =>
    req<{ ok: boolean }>(`/exam/mistakes/${questionId}`, { method: 'DELETE' }),
}
