'use client'
import { useEffect, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, ReceiptText, RefreshCw } from 'lucide-react'
import { credits } from '@/lib/http/account'
import { useLang } from '@/lib/i18n'
import { useResource } from '@/hooks/useResource'
import { useWorkspace } from '@/features/workspace/Workspace'
import { Blank, Button, Loading, Notice, Tool } from '@/design/ui'
import { confirmedPurchase, lastSession } from './checkout'
import { transactionName } from './pricing'

export function useLedger(userId: string, status: string | null) {
  const { wallet } = useWorkspace()
  const log = useResource(userId, credits.transactions)
  const [session] = useState(() => (status === 'success' ? lastSession(userId) : null))
  const receipt = confirmedPurchase(log.data ?? [], session)
  const refreshLog = log.refresh,
    refreshBalance = wallet.refresh
  useEffect(() => {
    if (!session || receipt) return
    // The redirect may beat the webhook. Read the ledger briefly, without resubmitting checkout.
    let attempts = 0
    const timer = window.setInterval(() => {
      if (++attempts >= 5) window.clearInterval(timer)
      void refreshLog()
    }, 3000)
    return () => window.clearInterval(timer)
  }, [refreshLog, session, receipt])
  useEffect(() => {
    if (receipt) void refreshBalance()
  }, [receipt, refreshBalance])
  return {
    log,
    receipt,
    refresh: () => {
      void refreshLog()
      void refreshBalance()
    },
  }
}

export function Ledger({ log, refresh }: ReturnType<typeof useLedger>) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const dateFormat = new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-AU', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  return (
    <section className="stack">
      <header className="spread">
        <h2 className="section-title">{zh ? '最近明细' : 'Recent transactions'}</h2>
        <Tool disabled={log.loading} label={zh ? '刷新明细' : 'Refresh history'} onClick={refresh}>
          <RefreshCw size={17} />
        </Tool>
      </header>
      {log.error && (
        <Notice>
          {log.error}{' '}
          <Button className="small" onClick={refresh}>
            {zh ? '重试' : 'Retry'}
          </Button>
        </Notice>
      )}
      {!log.data && log.loading ? (
        <Loading />
      ) : log.data?.length ? (
        <ol className="panel credit-rows">
          {log.data.map((row) => {
            const incoming = row.amount > 0
            const title = transactionName(row.type, lang)
            return (
              <li key={row.id}>
                <span className={'credit-sign' + (incoming ? ' incoming' : '')}>
                  {incoming ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                </span>
                <div>
                  <strong>{title}</strong>
                  {row.note && row.type !== 'purchase' && row.note !== title && (
                    <p className="fine">{row.note}</p>
                  )}
                  <time dateTime={row.created_at} className="fine">
                    {dateFormat.format(new Date(row.created_at))}
                  </time>
                </div>
                <b className={incoming ? 'incoming' : ''}>
                  {incoming ? '+' : ''}
                  {row.amount.toLocaleString()}
                </b>
              </li>
            )
          })}
        </ol>
      ) : (
        !log.error && <Blank icon={ReceiptText} title={zh ? '还没有积分记录' : 'No transactions yet'} />
      )}
    </section>
  )
}
