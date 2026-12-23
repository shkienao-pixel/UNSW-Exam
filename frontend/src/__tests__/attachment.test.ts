import { afterEach, it, expect, vi } from 'vitest'
import { attachment, durableAnswer } from '@/lib/attachments'
import { sameDocument, cacheNote } from '@/features/notes/saveQueue'
import { storeDraft } from '@/features/exams/draft'
import { saveThread, readThread } from '@/features/ask/history'

const base = 'https://local.invalid/storage/v1/object/sign/exam-study-images/'
const id = '/student/' + 'd'.repeat(32) + '.png'
const signed = (kind: string) => base + kind + id + '?token=old'
afterEach(() => vi.unstubAllGlobals())

it('only recognizes application study attachments, preserving arbitrary external links', () => {
  expect(attachment(signed('notes'))?.path).toBe('notes' + id)
  expect(attachment(signed('notes').replace('.png', '.svg'))).toBeUndefined()
  expect(attachment(signed('notes').replace('/student/', '/another/level/'))).toBeUndefined()
  expect(attachment('https://example.com/?next=' + signed('notes'))).toBeUndefined()
  const old = '[IMG:https://local.invalid/storage/v1/object/public/answer-images/student/previous.png]\nText'
  expect(durableAnswer(old)).toBe(old)
})

it('note equality ignores only expiring image links, not text or different pictures', () => {
  const block = (url: string) => [{ type: 'image', props: { url } }]
  expect(sameDocument(block(signed('notes')), block(signed('notes').replace('old', 'new')))).toBe(true)
  expect(sameDocument(block(signed('notes')), block(signed('notes').replace('dd', 'de')))).toBe(false)
  expect(sameDocument([{ text: signed('notes') }], [{ text: signed('notes').replace('old', 'new') }])).toBe(
    false,
  )
  expect(sameDocument(block('https://abc.test?x=one'), block('https://abc.test?x=two'))).toBe(false)
})

it('session drafts and chat history never need the old bearer in a private image URL', () => {
  const saved = new Map<string, string>()
  const storage = { setItem: (k: string, v: string) => saved.set(k, v), getItem: (k: string) => saved.get(k) }
  vi.stubGlobal('sessionStorage', storage)
  vi.stubGlobal('localStorage', storage)
  expect(cacheNote('n', [{ props: { url: signed('notes') } }])).toBe(true)
  expect(
    storeDraft('e', {
      ids: [1],
      index: 0,
      answers: { 1: '[IMG:' + signed('answers') + ']\nText' },
      flags: {},
    }),
  ).toBe(true)
  expect(
    saveThread('a', [
      {
        id: '1',
        role: 'assistant',
        content: 'Example\n\n---\n\n![辅助图解](' + signed('diagrams') + ')',
        imageUrl: signed('diagrams'),
      },
    ]),
  ).toBe(true)
  for (const text of saved.values()) {
    expect(text).not.toContain('token=')
    expect(text).toContain(id)
  }
  expect(readThread('a')[0].content).toBe('Example')
  expect(readThread('a')[0].imageUrl).toBe(base + 'diagrams' + id)
})
