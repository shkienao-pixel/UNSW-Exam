'use client'
import { useState } from 'react'
import { Copy, Plus, Trash2 } from 'lucide-react'
import { Button, Notice, Tool } from '@/design/ui'
import { useResource } from '@/hooks/useResource'
import { formatDate, idPart } from './api'
import { Action, Refresh, Results, useAdmin } from './shared'
interface Invite {
  id: string
  code: string
  note: string | null
  max_uses: number
  use_count: number
  created_at: string
}
export default function Invites() {
  const { client, lang, zh, message } = useAdmin()
  const [action, open] = useState<'create' | Invite | null>(null)
  const [quantity, set] = useState('1')
  const [note, write] = useState('')
  const [copyError, report] = useState('')
  const list = useResource('invites', () => client.get<Invite[]>('/admin/invites'))
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      report('')
      message(zh ? '邀请码已复制' : 'Invite copied')
    } catch {
      report(zh ? '无法访问剪贴板，请手动复制。' : 'Select and copy the code manually.')
    }
  }
  return (
    <div className="stack">
      <div className="spread">
        <span className="fine">
          {list.data?.length ?? '—'} {zh ? '个邀请码' : 'invites'}
        </span>
        <div className="cluster">
          <Refresh run={list.refresh} busy={list.loading} />
          <Button
            className="primary"
            onClick={() => {
              write('')
              set('1')
              open('create')
            }}
          >
            <Plus size={16} />
            {zh ? '生成邀请码' : 'New invite'}
          </Button>
        </div>
      </div>
      <Notice>{copyError}</Notice>
      <Results state={list} empty={!list.data?.length}>
        <ul className="panel admin-panel">
          {list.data?.map((row) => (
            <li key={row.id} className="admin-row">
              <div className="admin-info">
                <div className="cluster">
                  <code>{row.code}</code>
                  <Tool label={(zh ? '复制 ' : 'Copy ') + row.code} onClick={() => copy(row.code)}>
                    <Copy size={15} />
                  </Tool>
                  <span className="muted">{row.note}</span>
                </div>
                <p className="fine">{formatDate(row.created_at, lang)}</p>
              </div>
              <div className="admin-actions">
                <span className={'pill ' + (row.use_count >= row.max_uses ? 'orange' : 'green')}>
                  {row.use_count} / {row.max_uses} {zh ? '已使用' : 'used'}
                </span>
                <Tool
                  className="danger"
                  label={(zh ? '删除邀请码 ' : 'Delete invite ') + row.code}
                  onClick={() => open(row)}
                >
                  <Trash2 size={16} />
                </Tool>
              </div>
            </li>
          ))}
        </ul>
      </Results>
      {action === 'create' ? (
        <Action
          title={zh ? '生成邀请码' : 'Create invite'}
          label={zh ? '生成' : 'Create'}
          onClose={() => open(null)}
          disabled={!(Number.isSafeInteger(Number(quantity)) && Number(quantity) > 0)}
          commit={async () => {
            await client.post('/admin/invites', {
              note: note.trim() || undefined,
              max_uses: Number(quantity),
            })
            message(zh ? '邀请码已生成' : 'Invite created')
            await list.refresh()
          }}
        >
          <label className="field">
            {zh ? '可使用次数' : 'Usage limit'}
            <input
              className="control"
              required
              type="number"
              min={1}
              step={1}
              value={quantity}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <label className="field">
            {zh ? '备注（选填）' : 'Note (optional)'}
            <input className="control" value={note} onChange={(e) => write(e.target.value)} />
          </label>
        </Action>
      ) : (
        action && (
          <Action
            danger
            title={zh ? '删除邀请码？' : 'Delete invite?'}
            label={zh ? '删除' : 'Delete'}
            onClose={() => open(null)}
            commit={async () => {
              await client.remove('/admin/invites/' + idPart(action.id))
              list.mutate((rows) => rows.filter((r) => r.id !== action.id))
              message(zh ? '邀请码已删除' : 'Invite deleted')
            }}
          >
            <p className="admin-code">{action.code}</p>
          </Action>
        )
      )}
    </div>
  )
}
