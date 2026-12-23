import { it, expect } from 'vitest'
import { artifacts, courses, scopeSets, courseContent } from '@/lib/http/courses'
import { mockHttp } from './http'
const { reply, called } = mockHttp()

it.each([
  ['/courses', courses.list],
  ['/courses/a', () => courses.get('a')],
  ['/courses/a/artifacts', () => artifacts.list('a')],
  ['/courses/a/artifacts?status=pending', () => artifacts.own('a', 'pending')],
  ['/courses/a/artifacts?status=rejected', () => artifacts.own('a', 'rejected')],
  ['/courses/a/scope-sets', () => scopeSets.list('a')],
  ['/courses/a/course-content/summary/status', () => courseContent.status('a', 'summary')],
  ['/courses/a/course-content/outline/status', () => courseContent.status('a', 'outline')],
] as const)('reads from %s without inventing fields', async (path, load) => {
  reply({ received: 1 })
  expect(await load()).toEqual({ received: 1 })
  called(path)
})
it.each([401, 403, 404, 500])('status %d is an error, never an empty course list', async (status) => {
  reply({ detail: 'Unavailable' }, status)
  await expect(courses.list()).rejects.toMatchObject({ status, code: 'HTTP_' + status })
  called('/courses')
})
it('keeps a failed file request distinct from an empty group list', async () => {
  reply({ detail: 'Files offline' }, 503)
  reply([])
  await expect(artifacts.list('a')).rejects.toMatchObject({ status: 503 })
  expect(await scopeSets.list('a')).toEqual([])
})
it('uploads multipart files without setting a manual boundary', async () => {
  reply({ id: 14 })
  const file = new File(['%PDF-1.7'], 'lecture.pdf', { type: 'application/pdf' })
  expect(await artifacts.upload('a', file, 'revision')).toEqual({ id: 14 })
  const init = called('/courses/a/artifacts', 'POST')
  const data = init?.body as FormData
  expect(new Headers(init?.headers).has('Content-Type')).toBe(false)
  expect(data.get('doc_type')).toBe('revision')
  expect((data.get('file') as File).name).toBe('lecture.pdf')
})
it.each([
  ['scope-sets', 'POST', { name: '中期' }, () => scopeSets.create('a', '中期')],
  ['scope-sets/2', 'PATCH', { name: '期末' }, () => scopeSets.rename('a', 2, '期末')],
  ['scope-sets/2/items', 'PUT', { artifact_ids: [9, 5] }, () => scopeSets.updateItems('a', 2, [9, 5])],
  ['scope-sets/2/items', 'PUT', { artifact_ids: [] }, () => scopeSets.updateItems('a', 2, [])],
  ['scope-sets/2', 'DELETE', undefined, () => scopeSets.delete('a', 2)],
  [
    'artifacts/1/doc-type',
    'PATCH',
    { doc_type: 'lecture' },
    () => artifacts.updateDocType('a', 1, 'lecture'),
  ],
  ['artifacts/1/unlock', 'POST', undefined, () => artifacts.unlock('a', 1)],
  ['artifacts/unlock-all', 'POST', undefined, () => artifacts.unlockAll('a')],
  ['course-content/outline/unlock', 'POST', undefined, () => courseContent.unlock('a', 'outline')],
] as const)('scopes changes to %s with %s', async (suffix, method, body, submit) => {
  reply({ ok: true })
  expect(await submit()).toEqual({ ok: true })
  called('/courses/a/' + suffix, method, body)
})
