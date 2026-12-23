import { afterEach, expect, it, vi } from 'vitest'
import { readThread, saveThread } from '@/features/ask/history'
import { materialLink, materialRoute, sourceLink, pdfLink } from '@/features/resources/files'
import type { Artifact } from '@/lib/types'
import { returnRoute } from '@/lib/return-route'

const signed = 'https://storage.invalid/storage/v1/object/sign/materials/course/2.pdf?token=old'
const source = { artifact_id: 2, file_name: 'Lecture.pdf', storage_url: signed }
const file: Artifact = {
  id: 2,
  course_id: 'cs-1',
  file_name: source.file_name,
  file_hash: 'test',
  file_type: 'pdf',
  file_path: null,
  doc_type: 'lecture',
  created_at: '',
  status: 'approved',
  storage_url: signed,
}

afterEach(() => vi.unstubAllGlobals())

it('private citations reopen via an authenticated route and public references stay direct', () => {
  const destination = '/files/cs-1/2'
  expect(sourceLink('cs-1', source)).toBe(destination)
  expect(materialLink(file)).toBe(destination)
  expect(materialLink({ ...file, storage_url: null, storage_path: 'course/2.pdf' })).toBe(destination)
  expect(materialLink({ ...file, is_locked: true })).toBeUndefined()
  expect(sourceLink('cs-1', { ...source, storage_url: 'https://books.invalid/read' })).toBe(
    'https://books.invalid/read',
  )
  expect(sourceLink('cs-1', { ...source, storage_url: 'javascript:bad' })).toBeUndefined()
  expect(returnRoute(destination + '?token=private')).toBe(destination)
  expect(returnRoute('/files/cs-1/0')).toBe('/dashboard')
  expect(materialRoute('../cs-1', 2)).toBeUndefined()
  expect(materialRoute('cs-1', -1)).toBeUndefined()
})

it('stores the material identity without the signed token across repeated chat saves', () => {
  let raw = ''
  vi.stubGlobal('localStorage', {
    getItem: () => raw,
    setItem: (_key: string, value: string) => {
      raw = value
    },
  })
  expect(
    saveThread('test', [{ id: '1', role: 'assistant', content: 'See the lecture', sources: [source] }]),
  ).toBe(true)
  expect(raw).not.toContain('token')
  expect(saveThread('test', readThread('test'))).toBe(true)
  const restored = readThread('test')[0].sources![0]
  expect(sourceLink('cs-1', restored)).toBe('/files/cs-1/2')
  expect(restored.file_name).toBe('Lecture.pdf')
})

it('carries a verified PDF page through sign-in without persisting a signed URL', () => {
  expect(sourceLink('cs-1', source, 19)).toBe('/files/cs-1/2?page=19')
  expect(returnRoute('/files/cs-1/2?page=19&token=private')).toBe('/files/cs-1/2?page=19')
  expect(returnRoute('/files/cs-1/2?page=19%26unsafe')).toBe('/files/cs-1/2')
  expect(pdfLink(signed, 19)).toBe(signed + '#page=19')
  expect(pdfLink('javascript:alert(1)', 19)).toBeUndefined()
  expect(
    sourceLink('cs-1', { ...source, storage_url: 'https://books.invalid/doc.pdf?download=false' }, 19),
  ).toBe('https://books.invalid/doc.pdf?download=false#page=19')
  expect(sourceLink('cs-1', { ...source, file_name: 'guide.docx' }, 19)).toBe('/files/cs-1/2')
  for (const n of [NaN, 0, 1.2, -1, 1e15]) expect(sourceLink('cs-1', source, n)).toBe('/files/cs-1/2')
})
