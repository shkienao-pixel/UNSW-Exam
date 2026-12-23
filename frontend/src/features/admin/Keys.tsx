'use client'
import { Picker } from '@/design/Picker'
import { useState } from 'react'
import { KeyRound, Plus, Trash2 } from 'lucide-react'
import { useResource } from '@/hooks/useResource'
import { Button, Tool, Notice } from '@/design/ui'
import { formatDate, idPart } from './api'
import { useAdmin, Refresh, Results, Action } from './shared'

const providers = { openai: 'OpenAI', gemini: 'Google Gemini', deepseek: 'DeepSeek' }
type Provider = keyof typeof providers
interface Key {
  id: number
  provider: Provider
  label: string
  is_active: boolean
  updated_at: string
}
type Intent = { kind: 'create' } | { kind: 'activate' | 'delete'; key: Key }

function KeyAction({
  intent,
  close,
  refresh,
}: {
  intent: Intent
  close: () => void
  refresh: () => Promise<void>
}) {
  const { client, zh, message } = useAdmin()
  const [provider, set] = useState<Provider>('openai')
  const [label, name] = useState('')
  const [credential, input] = useState('')
  const deleting = intent.kind === 'delete'
  const creating = intent.kind === 'create'
  const title = creating
    ? zh
      ? '添加密钥'
      : 'Add key'
    : deleting
      ? zh
        ? '删除密钥？'
        : 'Delete key?'
      : zh
        ? '切换使用的密钥？'
        : 'Switch active key?'
  async function commit() {
    if (intent.kind === 'create') {
      await client.post('/admin/api-keys', {
        provider,
        label: label.trim() || undefined,
        api_key: credential.trim(),
      })
      input('')
    } else {
      const path = '/admin/api-keys/' + idPart(intent.key.id)
      if (intent.kind === 'delete') await client.remove(path)
      else await client.patch(path + '/activate')
    }
    await refresh()
    message(deleting ? (zh ? '密钥已删除' : 'Key deleted') : zh ? '已更新使用的密钥' : 'Active key updated')
  }
  return (
    <Action
      title={title}
      onClose={close}
      commit={commit}
      disabled={creating && !credential.trim()}
      danger={deleting}
      label={
        deleting
          ? zh
            ? '删除'
            : 'Delete'
          : creating
            ? zh
              ? '添加并启用'
              : 'Add and activate'
            : zh
              ? '启用'
              : 'Activate'
      }
    >
      {creating ? (
        <>
          <label className="field">
            {zh ? '服务商' : 'Provider'}
            <Picker<Provider>
              label={zh ? '服务商' : 'Provider'}
              value={provider}
              onChange={set}
              options={Object.entries(providers).map(([id, title]) => ({
                value: id as Provider,
                label: title,
              }))}
            />
          </label>
          <label className="field">
            {zh ? '名称（选填）' : 'Label (optional)'}
            <input className="control" value={label} onChange={(e) => name(e.target.value)} />
          </label>
          <label className="field">
            {zh ? 'API 密钥' : 'API key'}
            <input
              className="control"
              autoComplete="off"
              spellCheck={false}
              type="password"
              value={credential}
              onChange={(e) => input(e.target.value)}
              required
            />
          </label>
        </>
      ) : (
        <strong>
          {providers[intent.key.provider]} · {intent.key.label}
        </strong>
      )}
      <Notice tone={deleting ? 'warning' : 'info'}>
        {deleting
          ? zh
            ? '将从服务配置中移除此密钥。'
            : 'This removes the key from service configuration.'
          : zh
            ? '此操作会切换该服务商正在使用的密钥。其他密钥会保留。'
            : 'This changes the active key for this provider. Other keys are kept.'}
      </Notice>
    </Action>
  )
}

export default function Keys() {
  const { zh, lang, client } = useAdmin()
  const list = useResource('keys', () => client.get<Key[]>('/admin/api-keys'))
  const [intent, open] = useState<Intent | null>(null)
  return (
    <div className="stack">
      <div className="spread">
        <span className="fine">{zh ? '仅展示名称和启用状态。' : 'Only labels and status are shown.'}</span>
        <div className="cluster">
          <Refresh run={list.refresh} busy={list.loading} />
          <Button className="primary" onClick={() => open({ kind: 'create' })}>
            <Plus size={15} />
            {zh ? '添加密钥' : 'Add key'}
          </Button>
        </div>
      </div>
      <Results state={list}>
        {Object.entries(providers).map(([key, provider]) => {
          const rows = list.data?.filter((k) => k.provider === key) ?? []
          return (
            <section key={key} className="panel admin-panel">
              <h2 className="admin-topic admin-section-title">
                <KeyRound size={18} />
                {provider}
              </h2>
              {rows.length ? (
                rows.map((item) => (
                  <article key={item.id} className="admin-row">
                    <div className="admin-info">
                      <strong>{item.label || provider}</strong>
                      <p className="fine">
                        {zh ? '更新于 ' : 'Updated '}
                        {formatDate(item.updated_at, lang)}
                      </p>
                    </div>
                    <div className="admin-actions">
                      {item.is_active ? (
                        <span className="pill green">{zh ? '使用中' : 'Active'}</span>
                      ) : (
                        <Button
                          className="small tinted"
                          onClick={() => open({ kind: 'activate', key: item })}
                        >
                          {zh ? '启用' : 'Activate'}
                        </Button>
                      )}
                      <Tool
                        className="danger"
                        label={(zh ? '删除密钥 ' : 'Delete ') + item.label}
                        onClick={() => open({ kind: 'delete', key: item })}
                      >
                        <Trash2 size={16} />
                      </Tool>
                    </div>
                  </article>
                ))
              ) : (
                <article className="fine">{zh ? '尚未添加密钥' : 'No keys added'}</article>
              )}
            </section>
          )
        })}
      </Results>
      {intent && <KeyAction intent={intent} close={() => open(null)} refresh={list.refresh} />}
    </div>
  )
}
