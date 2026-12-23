import { req } from './client'
import type { Course, Artifact, ScopeSet, DocType, CourseContentStatus } from '../types'

export const courses = {
  list: () => req<Course[]>('/courses'),
  get: (id: string) => req<Course>(`/courses/${id}`),
  create: (code: string, name: string) =>
    req<Course>('/courses', { method: 'POST', body: JSON.stringify({ code, name }) }),
  delete: (id: string) => req<{ ok: boolean }>(`/courses/${id}`, { method: 'DELETE' }),
}

export const artifacts = {
  link: (courseId: string, id: number) =>
    req<{ storage_url: string; file_name: string; expires_in: number }>(
      '/courses/' + encodeURIComponent(courseId) + '/artifacts/' + id + '/link',
      { cache: 'no-store' },
    ),
  list: (courseId: string) => req<Artifact[]>(`/courses/${courseId}/artifacts`),
  own: (courseId: string, status: 'pending' | 'rejected') =>
    req<Artifact[]>(`/courses/${courseId}/artifacts?status=${status}`),
  upload: async (courseId: string, file: File, docType: DocType = 'lecture'): Promise<Artifact> => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('doc_type', docType)
    return req<Artifact>(`/courses/${courseId}/artifacts`, { method: 'POST', body: fd })
  },
  delete: (courseId: string, artifactId: number) =>
    req<{ ok: boolean }>(`/courses/${courseId}/artifacts/${artifactId}`, { method: 'DELETE' }),
  unlock: (courseId: string, artifactId: number) =>
    req<{ ok: boolean; already_unlocked: boolean; storage_url: string | null }>(
      `/courses/${courseId}/artifacts/${artifactId}/unlock`,
      { method: 'POST' },
    ),
  unlockAll: (courseId: string) =>
    req<{ ok: boolean; locked_count: number; unlocked_count: number; credits_spent: number }>(
      `/courses/${courseId}/artifacts/unlock-all`,
      { method: 'POST' },
    ),
  updateDocType: (courseId: string, artifactId: number, docType: string) =>
    req<Artifact>(`/courses/${courseId}/artifacts/${artifactId}/doc-type`, {
      method: 'PATCH',
      body: JSON.stringify({ doc_type: docType }),
    }),
}

export const scopeSets = {
  list: (courseId: string) => req<ScopeSet[]>(`/courses/${courseId}/scope-sets`),
  create: (courseId: string, name: string) =>
    req<ScopeSet>(`/courses/${courseId}/scope-sets`, { method: 'POST', body: JSON.stringify({ name }) }),
  rename: (courseId: string, scopeSetId: number, name: string) =>
    req<ScopeSet>(`/courses/${courseId}/scope-sets/${scopeSetId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),
  delete: (courseId: string, scopeSetId: number) =>
    req<{ ok: boolean }>(`/courses/${courseId}/scope-sets/${scopeSetId}`, { method: 'DELETE' }),
  updateItems: (courseId: string, scopeSetId: number, artifact_ids: number[]) =>
    req<ScopeSet>(`/courses/${courseId}/scope-sets/${scopeSetId}/items`, {
      method: 'PUT',
      body: JSON.stringify({ artifact_ids }),
    }),
}

export const enrollments = {
  status: () => req<import('../types').EnrollmentStatus>('/enrollments/status'),
  list: () =>
    req<{ id: number; course_id: string; term: string; year: number; created_at: string }[]>('/enrollments'),
  enroll: (course_id: string) =>
    req<{ ok: boolean; enrollment: object; term: string; year: number }>('/enrollments', {
      method: 'POST',
      body: JSON.stringify({ course_id }),
    }),
  check: (course_id: string) =>
    req<{ enrolled: boolean; term: string; year: number }>(`/enrollments/check/${course_id}`),
}

export const courseContent = {
  status: (courseId: string, contentType: 'summary' | 'outline') =>
    req<{ status: CourseContentStatus; credits_required: number }>(
      `/courses/${courseId}/course-content/${contentType}/status`,
    ),
  unlock: (courseId: string, contentType: 'summary' | 'outline') =>
    req<{ ok: boolean; already_unlocked: boolean; credits_spent?: number }>(
      `/courses/${courseId}/course-content/${contentType}/unlock`,
      { method: 'POST' },
    ),
  get: (courseId: string, contentType: 'summary' | 'outline') =>
    req<{ content_json: Record<string, unknown> }>(`/courses/${courseId}/course-content/${contentType}`),
}
