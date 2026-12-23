import { it, expect } from 'vitest'
import { credits } from '@/lib/http/account'
import { mockHttp } from './http'
const { reply, called, fetcher } = mockHttp()

it.each([0, 7, 180000])('retains a real balance of %i credits', async (balance) => {
  reply({ balance })
  expect(await credits.balance()).toEqual({ balance })
  called('/credits/balance')
})
it('preserves the settlement reference in the ledger', async () => {
  const ledger = [{ id: '1', amount: 1000, type: 'purchase', ref_id: 'order' }]
  reply(ledger)
  expect(await credits.transactions()).toEqual(ledger)
  called('/credits/transactions')
})
it('network errors do not become zero credits', async () => {
  fetcher.mockRejectedValueOnce(new TypeError('offline'))
  await expect(credits.balance()).rejects.toMatchObject({ status: 0 })
  called('/credits/balance')
})
it.each(['1000', '3000', '7000'] as const)(
  'creates one %s credit checkout with both return URLs',
  async (size) => {
    const success_url = 'https://example.invalid/credits?session_id={CHECKOUT_SESSION_ID}'
    const cancel_url = 'https://example.invalid/credits'
    reply({ session_id: '1', checkout_url: 'https://example.invalid/checkout' })
    expect(await credits.checkout(success_url, cancel_url, size)).toMatchObject({ session_id: '1' })
    called('/credits/checkout', 'POST', { success_url, cancel_url, package: size })
  },
)
