import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { POST as ask } from '@/app/api/generate/ask/route'
import { POST as explain } from '@/app/api/explain-with-image/route'
import { bounded, backend } from '@/server/backend'

const send = vi.fn()
const auth = 'Bearer example-student'
beforeEach(() => {
  send.mockReset()
  vi.stubGlobal('fetch', send)
  vi.stubEnv('BACKEND_URL', 'https://service.example.test/v1/')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function post(input: unknown, token = auth) {
  return new Request('https://app.example.test/api/', {
    method: 'POST',
    headers: { authorization: token, cookie: 'unrelated-cookie' },
    body: input instanceof FormData ? input : JSON.stringify(input),
  })
}

test('legacy text questions, scope and review clients use the configured backend', async () => {
  send.mockResolvedValueOnce(Response.json({ answer: 'reply' }))
  const res = await ask(
    post({ question: ' Q ', course_id: 'a-b', scope_set_id: '8', context_mode: 'revision' }),
  )
  expect((await res.json()).answer).toBe('reply')
  expect(res.headers.get('cache-control')).toContain('no-store')
  const [url, init] = send.mock.calls[0]
  expect(String(url)).toBe('https://service.example.test/v1/courses/a-b/generate/ask')
  expect(JSON.parse(init.body)).toEqual({ question: 'Q', scope_set_id: 8, context_mode: 'revision' })
  expect(init.headers.get('authorization')).toBe(auth)
  expect(init.headers.get('cookie')).toBeNull()
  expect(init.redirect).toBe('error')
  vi.stubEnv('BACKEND_URL', '')
  vi.stubEnv('NEXT_PUBLIC_API_URL', '/gateway')
  expect(backend('/review/settings').host).toBe('localhost:8005')
})

test('legacy multipart forwards only the answer input as one paid request', async () => {
  const form = new FormData()
  form.set('image_file', new File(['image'], 'example.png', { type: 'image/png' }))
  form.set('query_text', 'Explain')
  form.set('course_id', 'vision')
  form.set('unrelated', 'discard')
  send.mockResolvedValueOnce(Response.json({ answer: 'ok' }))
  expect((await ask(post(form))).status).toBe(200)
  const [url, init] = send.mock.calls[0]
  expect(url.pathname).toBe('/v1/courses/vision/generate/ask-image')
  expect(init.headers.get('content-type')).toBeNull()
  expect([...init.body.keys()]).toEqual(['query_text', 'image_file'])
  expect(init.body.get('image_file').type).toBe('image/png')
  expect(send).toHaveBeenCalledOnce()
})

test('bad credentials, invalid routes, empty inputs and large requests stop locally', async () => {
  expect((await ask(post({}, 'nonbearer'))).status).toBe(401)
  for (const course_id of ['../', '/other', 'a??', 'x%2fy', '']) {
    expect((await ask(post({ course_id, question: 'test' }))).status).toBe(400)
  }
  expect(
    (
      await ask(
        new Request('https://app.example.test', {
          headers: { authorization: auth },
          method: 'POST',
          body: '{',
        }),
      )
    ).status,
  ).toBe(400)
  expect((await explain(post({ question: '  ', answer: 'q' }))).status).toBe(400)
  const request = post({ question: 'a', answer: 'b' })
  request.headers.set('content-length', '4000000')
  expect((await explain(request)).status).toBe(413)
  await expect(bounded(post({ question: 'text' }), 4)).rejects.toMatchObject({ status: 413 })
  expect(send).not.toHaveBeenCalled()
})

test('payment details survive the proxy while upstream failures are private', async () => {
  const input = { question: 'q', answer: 'a' }
  send.mockResolvedValueOnce(
    Response.json({ detail: 'Not enough credits', balance: 10, required: 20 }, { status: 402 }),
  )
  const charge = await explain(post(input))
  expect(charge.status).toBe(402)
  expect(await charge.json()).toMatchObject({ error: 'Not enough credits', balance: 10, required: 20 })
  expect(send.mock.calls[0][0].pathname).toBe('/v1/generate/explain-with-image')
  send.mockResolvedValueOnce(Response.json({ detail: 'provider-secret' }, { status: 503 }))
  expect(await (await explain(post(input))).text()).not.toContain('provider-secret')
  send.mockRejectedValueOnce(new Error('provider-secret'))
  const reply = await explain(post(input))
  expect(reply.status).toBe(502)
  expect(await reply.text()).not.toContain('provider-secret')
})
