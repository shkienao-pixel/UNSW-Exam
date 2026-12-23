'use client'
import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button, Notice, Segments } from '@/design/ui'
import { useResource } from '@/hooks/useResource'
import { displayAmount } from '@/features/credits/pricing'
import { useAdmin, Action, Refresh, Results, Metrics } from './shared'
import { formatDate, idPart } from './api'

type Status = 'paid' | 'pending'
interface Order {
  id: string
  user_id: string
  user_email: string
  credits_amount: number
  price_cents: number
  currency: string
  status: Status
  stripe_session_id: string | null
  stripe_payment_intent: string | null
  created_at: string
  paid_at: string | null
}
export default function Orders() {
  const { zh, lang, client, message } = useAdmin()
  const [filter, choose] = useState<'all' | Status>('all')
  const [target, open] = useState<Order | null>(null)
  const orders = useResource(filter, () =>
    client.get<Order[]>('/admin/credit-orders' + (filter === 'all' ? '' : '?status=' + filter)),
  )
  const rows = orders.data ?? []
  const paid = rows.filter((o) => o.status === 'paid')
  const pending = rows.filter((o) => o.status === 'pending')
  const revenue = paid.reduce((sum, r) => sum + r.price_cents, 0)
  async function confirm(order: Order) {
    const receipt = await client.post<{ credits_granted: number; order_id: string }>(
      '/admin/credit-orders/' + idPart(order.id) + '/mark-paid',
    )
    if (receipt.order_id !== order.id || receipt.credits_granted !== order.credits_amount)
      throw new Error(zh ? '回执不完整，请核对订单记录。' : 'Incomplete receipt. Check the order list.')
    message((zh ? '已补发 ' : 'Credits granted ') + receipt.credits_granted.toLocaleString())
    await orders.refresh()
  }
  return (
    <div className="stack">
      <div className="admin-toolbar">
        <Segments<'all' | Status>
          label={zh ? '订单状态' : 'Order status'}
          value={filter}
          onChange={choose}
          options={[
            ['all', zh ? '全部' : 'All'],
            ['paid', zh ? '已到账' : 'Paid'],
            ['pending', zh ? '待处理' : 'Pending'],
          ]}
        />
        <Refresh run={orders.refresh} busy={orders.loading} />
      </div>
      {orders.data && (
        <Metrics
          items={[
            [zh ? '当前已付金额' : 'Paid value', displayAmount(revenue)],
            [zh ? '已到账' : 'Paid', paid.length],
            [zh ? '待处理' : 'Pending', pending.length],
          ]}
        />
      )}
      <Results state={orders} empty={!rows.length}>
        <ul className="panel admin-panel">
          {rows.map((o) => (
            <li key={o.id}>
              <div className="admin-row">
                <div className="admin-info">
                  <strong>{o.user_email || o.user_id}</strong>
                  <p className="fine">
                    {formatDate(o.created_at, lang)} · {o.credits_amount.toLocaleString()}{' '}
                    {zh ? '积分' : 'credits'}
                  </p>
                </div>
                <div className="admin-actions">
                  <b>{displayAmount(o.price_cents)}</b>
                  <span className={'pill ' + (o.status === 'paid' ? 'green' : 'orange')}>
                    {o.status === 'paid' ? (zh ? '已到账' : 'Paid') : zh ? '待处理' : 'Pending'}
                  </span>
                  {o.status === 'pending' && (
                    <Button className="small" onClick={() => open(o)}>
                      {zh ? '手动补发' : 'Grant credits'}
                    </Button>
                  )}
                </div>
              </div>
              <div className="cluster fine mt-3">
                <span>
                  {zh ? '订单号 ' : 'Order '}
                  {o.id}
                </span>
                {o.paid_at && (
                  <span>
                    {zh ? '到账 ' : 'Paid '}
                    {formatDate(o.paid_at, lang)}
                  </span>
                )}
                {o.stripe_session_id && (
                  <a
                    className="action-link"
                    rel="noopener noreferrer"
                    target="_blank"
                    href={'https://dashboard.stripe.com/payments/' + idPart(o.stripe_payment_intent || '')}
                  >
                    Stripe <ExternalLink size={13} />
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Results>
      {target && (
        <Action
          title={zh ? '手动补发积分？' : 'Grant credits manually?'}
          onClose={() => open(null)}
          label={zh ? '确认补发' : 'Confirm grant'}
          commit={() => confirm(target)}
        >
          <strong className="admin-text">{target.user_email || target.user_id}</strong>
          <p>
            {displayAmount(target.price_cents)} · {target.credits_amount.toLocaleString()}{' '}
            {zh ? '积分' : 'credits'}
          </p>
          <span className="fine admin-text">{target.id}</span>
          <Notice tone="warning">
            {zh
              ? '请先在 Stripe 核对付款。确认后会把此订单标为已支付，并向该用户发放积分。'
              : 'Verify payment in Stripe first. This marks the order paid and issues credits to this user.'}
          </Notice>
        </Action>
      )}
    </div>
  )
}
