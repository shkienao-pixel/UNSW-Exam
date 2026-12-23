import { it, expect } from 'vitest'
import { enrollments } from '@/lib/http/courses'
import { mockHttp } from './http'
const { reply, called } = mockHttp()

it.each([true, false])('uses the server enrollment state %s', async (enrolled) => {
  const payload = { enrolled, term: 'T3', year: 2026 }
  reply(payload)
  expect(await enrollments.check('vision')).toEqual(payload)
  called('/enrollments/check/vision')
})
it.each([0, 50, 125])('respects a configured price of %i', async (cost) => {
  const status = { current_term: 'T2', enrollment_cost: cost }
  reply(status)
  expect(await enrollments.status()).toEqual(status)
  called('/enrollments/status')
})
it.each([401, 403, 500])('does not substitute example prices or terms on status %i', async (status) => {
  reply({ detail: 'Offline' }, status)
  await expect(enrollments.status()).rejects.toMatchObject({ status })
  called('/enrollments/status')
})
it('sends a single enrollment request without a client-controlled cost', async () => {
  reply({ ok: true, term: 'T2', year: 2027 })
  expect(await enrollments.enroll('vision')).toMatchObject({ ok: true })
  called('/enrollments', 'POST', { course_id: 'vision' })
})
it('uses actual remaining and required credits after a payment error', async () => {
  reply({ detail: 'Insufficient', balance: 51, required: 125 }, 402)
  await expect(enrollments.enroll('vision')).rejects.toMatchObject({
    status: 402,
    balance: 51,
    required: 125,
  })
  called('/enrollments', 'POST')
})
