'use client'
import { useRef, useState } from 'react'
import { Notice } from '@/design/ui'
import { formatDate } from './api'
import { useAdmin, Action } from './shared'

export interface Profile {
  id: string
  email: string
  email_confirmed: boolean
  created_at: string
  last_sign_in_at: string | null
}

interface Props {
  user: Profile
  duplicates: Profile[]
  removed: (id: string) => void
  close: () => void
}
export function RemoveAccounts({ user, duplicates, removed: forget, close }: Props) {
  const { client, zh, message, lang } = useAdmin()
  const [others, select] = useState<string[]>([])
  const selected = duplicates.filter((row) => others.includes(row.id))
  const needsCleanup = useRef(false)

  const count = selected.length + 1
  const single = zh ? '确认删除' : 'Delete'
  const multiple = zh ? '确认删除 ' + count + ' 个账号' : 'Delete ' + count + ' accounts'
  async function commit() {
    // Process the main profile last. If a later operation fails, keep the dialog
    // open for just the remaining IDs, without repeating confirmed deletions.
    let removed = 0
    for (const profile of [...selected, user]) {
      try {
        const receipt = await client.removeUser(profile.id, profile.email)
        if (receipt.ok !== true || receipt.id !== profile.id)
          throw new Error(
            zh ? '删除结果未确认，请刷新用户列表。' : 'Removal is unconfirmed. Refresh the user list.',
          )
        if (receipt.balance_cleared === false) needsCleanup.current = true
        forget(profile.id)
        removed++
      } catch (error) {
        if (!removed) throw error
        throw new Error(
          zh
            ? '已删除 ' + removed + ' 个账号，其余账号的删除结果未确认。请先刷新。'
            : removed + ' accounts removed. Refresh to check the remaining accounts.',
        )
      }
    }
    if (needsCleanup.current) {
      message(
        zh ? '账号已删除，积分余额清理仍需核实。' : 'Accounts removed. Check the remaining balance records.',
      )
    } else
      message(
        removed === 1
          ? zh
            ? '已删除用户'
            : 'User deleted'
          : zh
            ? '已删除 ' + removed + ' 个账号'
            : removed + ' accounts deleted',
      )
  }
  return (
    <Action
      title={zh ? '删除用户？' : 'Delete user?'}
      label={count > 1 ? multiple : single}
      danger
      onClose={close}
      commit={commit}
    >
      <strong className="admin-text">{user.email || user.id}</strong>
      <div className="fine admin-text">
        {formatDate(user.created_at, lang)} · {user.id}
      </div>
      {!!duplicates.length && (
        <div className="stack">
          <strong>{zh ? '同时删除同邮箱的其他账号' : 'Also delete accounts with the same address'}</strong>
          {duplicates.map((row) => (
            <label className="duplicate-row" key={row.id}>
              <input
                type="checkbox"
                checked={others.includes(row.id)}
                onChange={(e) =>
                  select(e.target.checked ? [...others, row.id] : others.filter((id) => id !== row.id))
                }
              />
              <span>
                {formatDate(row.created_at, lang)} ·{' '}
                {row.email_confirmed ? (zh ? '已验证' : 'Verified') : zh ? '未验证' : 'Unverified'}
                <br />
                <span className="fine admin-text">{row.id}</span>
              </span>
            </label>
          ))}
        </div>
      )}

      <Notice tone="warning">
        {zh ? '将永久删除选中的账号。此操作无法撤销。' : 'The selected accounts will be permanently deleted.'}
      </Notice>
    </Action>
  )
}
