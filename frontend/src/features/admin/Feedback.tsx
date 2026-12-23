'use client'
import { useState } from 'react'
import { ExternalLink, Sparkles } from 'lucide-react'
import { Button, Notice, Segments, Dialog } from '@/design/ui'
import { Markdown } from '@/design/Markdown'
import { useResource } from '@/hooks/useResource'
import { fileUrl } from '@/features/resources/files'
import { errorMessage } from '@/lib/http/client'
import { useAdmin, Refresh, Results, Action } from './shared'
import { formatDate, idPart } from './api'

const labels = {
  pending: ['待处理', 'Pending'],
  in_progress: ['处理中', 'In progress'],
  resolved: ['已解决', 'Resolved'],
  adopted: ['已采纳', 'Adopted'],
}
type Status = keyof typeof labels
type Filter = 'all' | Status
interface Entry {
  id: string
  user_id: string | null
  page_url: string
  content: string
  status: Status
  created_at: string
}
interface Summary {
  summary: string
  feedback_count: number
  analyzed_at: string
}
export default function Feedback() {
  const { zh, lang, client, message } = useAdmin()
  const [filter, choose] = useState<Filter>('all')
  const [summary, show] = useState<Summary | null>(null)
  const [adopt, open] = useState<Entry | null>(null)
  const [busy, wait] = useState('')
  const [error, report] = useState('')
  const list = useResource(filter, () =>
    client.get<Entry[]>('/admin/feedback' + (filter === 'all' ? '' : '?status=' + filter)),
  )
  const rows = list.data ?? []
  const title = (s: Status) => labels[s][zh ? 0 : 1]
  async function run(id: string, action: () => Promise<void>) {
    if (busy) return
    wait(id)
    report('')
    try {
      await action()
    } catch (e) {
      report(errorMessage(e))
    } finally {
      wait('')
    }
  }
  async function change(item: Entry, status: Status) {
    const response = await client.patch<Entry>('/admin/feedback/' + idPart(item.id), { status })
    if (response.status !== status)
      throw new Error(zh ? '请刷新确认状态。' : 'Refresh to verify the new status.')
    list.mutate((prev) =>
      prev
        .map((row) => (row.id === item.id ? { ...row, ...response } : row))
        .filter((row) => filter === 'all' || row.status === filter),
    )
    message(zh ? '反馈状态已更新' : 'Feedback updated')
  }
  return (
    <div className="stack">
      <div className="admin-toolbar">
        <Segments<Filter>
          label={zh ? '反馈状态' : 'Feedback status'}
          value={filter}
          options={[
            ['all', zh ? '全部' : 'All'],
            ...Object.keys(labels).map((s) => [s as Status, title(s as Status)] as const),
          ]}
          onChange={choose}
        />
        <div className="cluster">
          <Refresh run={list.refresh} busy={list.loading} />
          <Button
            className="primary small"
            disabled={!!busy}
            busy={busy === 'summary'}
            onClick={() =>
              run('summary', async () => show(await client.get<Summary>('/admin/feedback/ai-summary')))
            }
          >
            <Sparkles size={16} />
            {zh ? 'AI 汇总' : 'AI summary'}
          </Button>
        </div>
      </div>
      <Notice>{error}</Notice>
      <Results state={list} empty={!rows.length}>
        <ul className="panel admin-panel">
          {rows.map((item) => {
            const next =
              item.status === 'pending' ? 'in_progress' : item.status === 'in_progress' ? 'resolved' : null
            const url = fileUrl(item.page_url)
            return (
              <li key={item.id} className="stack">
                <div className="spread">
                  <div className="cluster fine">
                    <span className={'pill ' + (item.status === 'pending' ? 'orange' : next ? '' : 'green')}>
                      {title(item.status)}
                    </span>
                    {formatDate(item.created_at, lang)}
                  </div>
                  {url ? (
                    <a className="action-link" href={url} target="_blank" rel="noopener noreferrer">
                      {zh ? '反馈页面' : 'Source page'}
                      <ExternalLink size={14} />
                    </a>
                  ) : (
                    <span className="fine">{item.page_url}</span>
                  )}
                </div>
                <p className="admin-text">{item.content}</p>
                <div className="spread">
                  <span className="fine">{item.user_id || (zh ? '未记录用户' : 'Unknown user')}</span>
                  {next && (
                    <div className="admin-actions">
                      <Button
                        className="small"
                        disabled={!!busy}
                        busy={busy === item.id}
                        onClick={() => run(item.id, () => change(item, next))}
                      >
                        {(zh ? '标记为' : 'Mark ') + title(next)}
                      </Button>
                      {item.status === 'in_progress' && (
                        <Button className="small tinted" disabled={!!busy} onClick={() => open(item)}>
                          {zh ? '采纳' : 'Adopt'}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </Results>
      {summary && (
        <Dialog title={zh ? '反馈汇总' : 'Feedback summary'} width={800} onClose={() => show(null)}>
          <p className="fine">
            {summary.feedback_count} {zh ? '条反馈' : 'reports'} · {formatDate(summary.analyzed_at, lang)}
          </p>
          <Markdown>{summary.summary}</Markdown>
        </Dialog>
      )}
      {adopt && (
        <Action
          title={zh ? '采纳这条反馈？' : 'Adopt feedback?'}
          label={zh ? '确认采纳' : 'Adopt'}
          onClose={() => open(null)}
          commit={() => change(adopt, 'adopted')}
        >
          <p className="admin-text">{adopt.content}</p>
          {adopt.user_id && (
            <Notice tone="info">
              {zh
                ? '首次采纳会向提交者发放 1 积分。'
                : 'First-time adoption rewards the submitter with 1 credit.'}
            </Notice>
          )}
        </Action>
      )}
    </div>
  )
}
