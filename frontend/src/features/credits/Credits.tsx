'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Check, ChevronRight, Coins, LockKeyhole } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { useLang } from '@/lib/i18n'
import { errorMessage } from '@/lib/http/client'
import { useWorkspace } from '@/features/workspace/Workspace'
import { Blank, Button, Dialog, Notice, PageHead } from '@/design/ui'
import { beginCheckout } from './checkout'
import { rates, packages, transactionName, displayAmount } from './pricing'
import { Ledger, useLedger } from './Ledger'
import './credits.css'

function RateSheet({ onClose }: { onClose: () => void }) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  return (
    <Dialog title={zh ? '积分使用说明' : 'Credit rates'} onClose={onClose}>
      <dl className="cost-list">
        {Object.entries(rates)
          .filter(([type]) => type !== 'gen_plan')
          .map(([type, n]) => (
            <div className="spread" key={type}>
              <dt>{transactionName(type, lang)}</dt>
              <dd>
                {n} {zh ? '积分' : 'credits'}
              </dd>
            </div>
          ))}
      </dl>
      <p className="fine">
        {zh
          ? '批量解锁按实际解锁的文件数计费。课程内容以解锁前显示的费用为准。'
          : 'Bulk access is charged per newly unlocked file. Check the amount shown before unlocking course content.'}
      </p>
    </Dialog>
  )
}

function Store({ userId }: { userId: string }) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const { balance, wallet } = useWorkspace()
  const status = useSearchParams().get('pay')
  const ledger = useLedger(userId, status)
  const [ratesOpen, showRates] = useState(false)
  const [selected, select] = useState<(typeof packages)[number]>(packages[0])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function checkout() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await beginCheckout(selected.id, userId)
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }
  return (
    <>
      <PageHead title={zh ? '我的积分' : 'Credits'}>
        <button type="button" className="action-link" onClick={() => showRates(true)}>
          {zh ? '积分怎么用' : 'Credit rates'}
          <ChevronRight size={16} />
        </button>
      </PageHead>
      <div className="stack credit-page">
        {status === 'cancel' ? (
          <Notice tone="info">{zh ? '已退出支付。' : 'You left checkout.'}</Notice>
        ) : status === 'success' ? (
          ledger.receipt ? (
            <Notice tone="success">
              {(zh ? '积分已到账 +' : 'Credits received +') + ledger.receipt.amount.toLocaleString()}
            </Notice>
          ) : (
            <Notice tone="info">
              {zh
                ? '已从收银台返回，到账情况请以积分明细为准。'
                : 'Back from checkout. Check recent transactions to confirm your purchase.'}
              <button className="action-link" onClick={ledger.refresh}>
                {zh ? '刷新' : 'Refresh'}
              </button>
            </Notice>
          )
        ) : null}
        <section className="panel inset credit-total">
          <div className="cluster">
            <Coins size={18} />
            {zh ? '可用积分' : 'Available credits'}
          </div>
          <strong>{balance?.toLocaleString() ?? '—'}</strong>
          {wallet.error && (
            <Notice>
              {wallet.error}{' '}
              <button type="button" className="action-link" onClick={ledger.refresh}>
                {zh ? '重试' : 'Retry'}
              </button>
            </Notice>
          )}
        </section>
        <section className="stack">
          <h2 className="section-title">{zh ? '充值积分' : 'Add credits'}</h2>
          <div className="credit-packs" role="group" aria-label={zh ? '选择充值金额' : 'Choose a package'}>
            {packages.map((pkg) => {
              const active = pkg.id === selected.id
              return (
                <button
                  key={pkg.id}
                  type="button"
                  className="panel"
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => {
                    select(pkg)
                    setError('')
                  }}
                >
                  <span className="credit-check">{active && <Check strokeWidth={3} size={14} />}</span>
                  <span>
                    <b>{pkg.amount.toLocaleString()}</b> {zh ? '积分' : 'credits'}
                  </span>
                  <span>{displayAmount(pkg.cents)}</span>
                </button>
              )
            })}
          </div>
          <Notice>{error}</Notice>
          <div className="spread credit-checkout">
            <span className="fine cluster">
              <LockKeyhole size={14} />
              {zh ? 'Stripe 支付 · 澳元一次性结算' : 'Stripe · One-time payment in AUD'}
            </span>
            <Button busy={busy} className="primary" onClick={checkout}>
              {zh ? '前往支付' : 'Go to checkout'} · {displayAmount(selected.cents)}
            </Button>
          </div>
        </section>
        <Ledger {...ledger} />
      </div>
      {ratesOpen && <RateSheet onClose={() => showRates(false)} />}
    </>
  )
}

export default function Credits() {
  const { user, role } = useAuth()
  const zh = useLang().lang === 'zh'
  return (
    <div className="page narrow">
      {role === 'guest' || !user ? (
        <Blank icon={Coins} title={zh ? '注册后可管理积分' : 'Sign up to manage credits'}>
          <Link href="/register" className="btn primary">
            {zh ? '注册账号' : 'Sign up'}
          </Link>
        </Blank>
      ) : (
        <Store key={user.id} userId={user.id} />
      )}
    </div>
  )
}
