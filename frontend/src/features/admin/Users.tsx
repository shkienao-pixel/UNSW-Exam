'use client'
import { useState, useRef, useEffect } from 'react'
import { Coins, Trash2, MailCheck } from 'lucide-react'
import { Button, Segments, Tool, Notice } from '@/design/ui'
import { useResource } from '@/hooks/useResource'
import { formatDate, idPart } from './api'
import { useAdmin, Action, Find, Refresh, Results } from './shared'
import { RemoveAccounts, type Profile } from './RemoveAccounts'

type Target = { action: 'verify' | 'delete' | 'adjust'; user: Profile }
type UsersPage = { users: Profile[]; credits: Record<string, number>; time: number }
type Filter = 'all' | 'verified' | 'unverified'

function UpdateUser({
  target,
  duplicates,
  balance,
  update,
  close,
}: {
  target: Target
  duplicates: Profile[]
  balance: number
  update: (change: (page: UsersPage) => UsersPage) => void
  close: () => void
}) {
  const { client, zh, message } = useAdmin()
  const { action, user } = target
  const [sign, choose] = useState<'add' | 'deduct'>('add')
  const [amount, count] = useState('50')
  const [reason, write] = useState('')
  const n = Number(amount)
  const valid = Number.isSafeInteger(n) && n > 0
  const path = '/admin/users/' + idPart(user.id)
  async function commit() {
    if (action === 'adjust') {
      const response = await client.post<{ balance: number }>(path + '/credits/adjust', {
        action: sign,
        amount: n,
        note: reason.trim() || undefined,
      })
      if (!Number.isFinite(response.balance))
        throw new Error(zh ? '未收到余额，请刷新确认。' : 'Missing balance. Refresh before retrying.')
      update((page) => ({ ...page, credits: { ...page.credits, [user.id]: response.balance } }))
      message(user.email + (zh ? ' 当前余额为 ' : ' · Balance ') + response.balance.toLocaleString())
    } else if (action === 'verify') {
      await client.post(path + '/confirm-email')
      update((page) => ({
        ...page,
        users: page.users.map((row) => (row.id === user.id ? { ...row, email_confirmed: true } : row)),
      }))
      message(zh ? '邮箱已验证' : 'Email verified')
    }
  }
  if (action === 'adjust')
    return (
      <Action
        title={zh ? '调整积分' : 'Adjust balance'}
        commit={commit}
        onClose={close}
        label={zh ? '确认调整' : 'Apply'}
        disabled={!valid}
      >
        <p className="admin-text">{user.email}</p>
        <Segments<'add' | 'deduct'>
          value={sign}
          label={zh ? '操作' : 'Change'}
          onChange={choose}
          options={[
            ['add', zh ? '增加' : 'Add'],
            ['deduct', zh ? '扣减' : 'Deduct'],
          ]}
        />
        <label className="field">
          {zh ? '积分数' : 'Credits'}
          <input
            className="control"
            inputMode="numeric"
            type="number"
            required
            min={1}
            step={1}
            value={amount}
            onChange={(e) => count(e.target.value)}
          />
        </label>
        <label className="field">
          {zh ? '备注（选填）' : 'Note (optional)'}
          <input className="control" value={reason} onChange={(e) => write(e.target.value)} />
        </label>
        <p className="spread">
          <span className="muted">{zh ? '预计余额' : 'Estimated balance'}</span>
          <b>
            {balance.toLocaleString()} →{' '}
            {valid ? Math.max(0, balance + (sign === 'add' ? n : -n)).toLocaleString() : '—'}
          </b>
        </p>
      </Action>
    )

  if (action === 'delete')
    return (
      <RemoveAccounts
        user={user}
        duplicates={duplicates}
        removed={(id) => update((page) => ({ ...page, users: page.users.filter((row) => row.id !== id) }))}
        close={close}
      />
    )
  return (
    <Action
      title={zh ? '手动验证邮箱？' : 'Verify email?'}
      label={zh ? '确认验证' : 'Verify'}
      onClose={close}
      commit={commit}
    >
      <strong className="admin-text">{user.email || user.id}</strong>
      <Notice tone="warning">
        {zh ? '确认后无需用户再通过邮件验证。' : 'This confirms the address without an email challenge.'}
      </Notice>
    </Action>
  )
}

export default function Users() {
  const { zh, lang, client, message } = useAdmin()
  const [query, search] = useState('')
  const [filter, choose] = useState<Filter>('all')
  const [target, open] = useState<Target | null>(null)
  const previous = useRef<Set<string>>(null)
  const list = useResource('users', async () => {
    const [users, credits] = await Promise.all([
      client.get<Profile[]>('/admin/users?include_unverified=true'),
      client.get<Record<string, number>>('/admin/users/credits'),
    ])
    return { users, credits, time: Date.now() }
  })
  const { refresh, loading, data } = list
  useEffect(() => {
    if (target || loading) return
    const timer = setInterval(() => {
      if (!document.hidden) void refresh()
    }, 15000)
    return () => clearInterval(timer)
  }, [refresh, loading, target])
  useEffect(() => {
    if (!data) return
    const added = data.users.filter((row) => previous.current && !previous.current.has(row.id)).length
    if (added) message(zh ? '新增 ' + added + ' 位用户' : added + ' new users')
    previous.current = new Set(data.users.map((row) => row.id))
  }, [data, zh, message])
  const users =
    data?.users.filter(
      (row) =>
        (filter === 'all' || row.email_confirmed === (filter === 'verified')) &&
        (row.email || row.id).toLowerCase().includes(query.trim().toLowerCase()),
    ) ?? []
  return (
    <div className="stack">
      <div className="admin-toolbar">
        <Find value={query} set={search} label={zh ? '搜索邮箱' : 'Search email'} />
        <Segments<Filter>
          value={filter}
          onChange={choose}
          label={zh ? '邮箱验证' : 'Verification'}
          options={[
            ['all', zh ? '全部' : 'All'],
            ['verified', zh ? '已验证' : 'Verified'],
            ['unverified', zh ? '未验证' : 'Unverified'],
          ]}
        />
      </div>
      <div className="spread">
        <span className="fine">
          {zh ? '每 15 秒刷新' : 'Refreshes every 15s'}
          {data && ' · ' + new Date(data.time).toLocaleTimeString()}
        </span>
        <div className="cluster fine">
          {users.length} {zh ? '位用户' : 'users'}
          <Refresh run={refresh} busy={loading} />
        </div>
      </div>
      <Results state={list} empty={!users.length}>
        <ul className="panel admin-panel">
          {users.map((user) => (
            <li key={user.id} className="admin-row">
              <div className="admin-info">
                <strong>{user.email}</strong>
                <div className="cluster fine">
                  <span className={'pill ' + (user.email_confirmed ? 'green' : 'orange')}>
                    {user.email_confirmed ? (zh ? '已验证' : 'Verified') : zh ? '未验证' : 'Unverified'}
                  </span>
                  <span>
                    {zh ? '注册 ' : 'Joined '}
                    {formatDate(user.created_at, lang, true)}
                  </span>
                  <span>
                    {zh ? '最近登录 ' : 'Last sign-in '}
                    {formatDate(user.last_sign_in_at, lang)}
                  </span>
                </div>
              </div>
              <div className="admin-actions">
                {!user.email_confirmed && (
                  <Button className="small" onClick={() => open({ action: 'verify', user })}>
                    <MailCheck size={15} />
                    {zh ? '验证邮箱' : 'Verify'}
                  </Button>
                )}
                <Button className="small tinted" onClick={() => open({ action: 'adjust', user })}>
                  <Coins size={15} />
                  {(data?.credits[user.id] ?? 0).toLocaleString()} {zh ? '积分' : 'credits'}
                </Button>
                <Tool
                  className="danger"
                  label={(zh ? '删除用户 ' : 'Delete ') + user.email}
                  onClick={() => open({ action: 'delete', user })}
                >
                  <Trash2 size={16} />
                </Tool>
              </div>
            </li>
          ))}
        </ul>
      </Results>
      {target && data && (
        <UpdateUser
          target={target}
          duplicates={data.users.filter(
            (row) =>
              row.id !== target.user.id &&
              !!row.email &&
              row.email.trim().toLowerCase() === (target.user.email || '').trim().toLowerCase(),
          )}
          balance={data.credits[target.user.id] ?? 0}
          update={list.mutate}
          close={() => open(null)}
        />
      )}
    </div>
  )
}
