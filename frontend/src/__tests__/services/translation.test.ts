import { it, expect } from 'vitest'
import { translateTexts } from '@/lib/http/generation'
import { mockHttp } from './http'
const { reply, called, fetcher } = mockHttp()

it('returns ordered translations with a Chinese default', async () => {
  const texts = ['Hello', 'World']
  reply({ translations: ['你好', '世界'] })
  expect(await translateTexts('a', texts)).toEqual(['你好', '世界'])
  called('/courses/a/generate/translate', 'POST', { texts, target_lang: 'zh' })
})
it('uses the requested target language and forwards cancellation', async () => {
  const signal = new AbortController().signal
  reply({ translations: ['Example'] })
  expect(await translateTexts('a', ['样例'], 'en', signal)).toEqual(['Example'])
  expect(
    called('/courses/a/generate/translate', 'POST', { texts: ['样例'], target_lang: 'en' })?.signal,
  ).toBe(signal)
})
it('does not send an empty batch', async () => {
  expect(await translateTexts('a', [])).toEqual([])
  expect(fetcher).not.toHaveBeenCalled()
})
it.each([
  null,
  {},
  { translations: [] },
  { translations: ['One'] },
  { translations: ['One', 'Two', 'Extra'] },
  { translations: ['One', 1] },
  { translations: ['One', ' '] },
])('rejects mismatched server data %#', async (body) => {
  reply(body)
  await expect(translateTexts('a', ['a', 'b'])).rejects.toMatchObject({ status: 502 })
  called('/courses/a/generate/translate', 'POST')
})
it('preserves server errors for the retry button', async () => {
  reply({ detail: 'TRANSLATION_UNAVAILABLE' }, 502)
  await expect(translateTexts('a', ['test'])).rejects.toMatchObject({ status: 502 })
})
