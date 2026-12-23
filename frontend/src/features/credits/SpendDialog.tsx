'use client'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { Dialog, Notice, Button } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { useWorkspace } from '@/features/workspace/Workspace'
import { errorMessage } from '@/lib/http/client'

export function SpendDialog({
  title,
  detail,
  cost,
  onClose,
  onConfirm,
  label,
  refresh = true,
  disabled = false,
}: {
  title: ReactNode
  detail?: ReactNode
  cost: number
  onClose: () => void
  onConfirm: () => Promise<unknown>
  label?: string
  refresh?: boolean
  disabled?: boolean
}) {
  const zh = useLang().lang === 'zh'
  const { wallet, balance, guest } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const low = balance !== null && balance < cost
  async function handle() {
    if (disabled || busy || guest || low) return
    setBusy(true)
    setError('')
    try {
      await onConfirm()
      if (refresh) void wallet.refresh()
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog title={title} onClose={onClose} busy={busy}>
      <fieldset className="muted" disabled={busy}>
        {detail}
      </fieldset>
      {guest ? (
        <Notice tone="info">{zh ? '请注册后使用此功能。' : 'Create an account to use this tool.'}</Notice>
      ) : (
        <>
          <div className="spread">
            <span>{zh ? '本次费用' : 'Cost'}</span>
            <b>
              {cost} {zh ? '积分' : 'credits'}
            </b>
          </div>
          {balance !== null && (
            <p className="fine">
              {zh ? '当前余额 ' : 'Available credits '}
              {balance.toLocaleString()}
            </p>
          )}
        </>
      )}
      <Notice>{error}</Notice>
      <div className="sheet-actions">
        <Button onClick={onClose} disabled={busy}>
          {zh ? '取消' : 'Cancel'}
        </Button>
        {guest ? (
          <Link className="btn primary" href="/register">
            {zh ? '注册账号' : 'Sign up'}
          </Link>
        ) : low ? (
          <Link className="btn primary" prefetch={false} href="/credits">
            {zh ? '积分不足，去充值' : 'Buy credits'}
          </Link>
        ) : (
          <Button className="primary" busy={busy} disabled={disabled} onClick={handle}>
            {label || (zh ? '确认' : 'Confirm')}
          </Button>
        )}
      </div>
    </Dialog>
  )
}
