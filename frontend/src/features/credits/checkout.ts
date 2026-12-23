import { credits } from '@/lib/http/account'
import type { PackageId } from './pricing'
export type Transaction = Awaited<ReturnType<typeof credits.transactions>>[number]
const key = (userId: string) => 'checkout:' + userId

export function confirmedPurchase(rows: Transaction[], session: string | null) {
  if (!session) return undefined
  return rows.find((row) => row.type === 'purchase' && row.ref_id === session && row.amount > 0)
}

export function lastSession(user: string) {
  try {
    return sessionStorage.getItem(key(user))
  } catch {
    return null
  }
}

export async function beginCheckout(pkg: PackageId, userId: string) {
  const base = window.location.origin + '/credits?pay='
  const { checkout_url, session_id } = await credits.checkout(base + 'success', base + 'cancel', pkg)
  const target = new URL(checkout_url)
  if (target.origin !== 'https://checkout.stripe.com' || !session_id)
    throw new Error('Invalid Stripe checkout URL')
  try {
    sessionStorage.setItem(key(userId), session_id)
  } catch {
    /* The transaction list remains available. */
  }
  window.location.assign(target.href)
}
