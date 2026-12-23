import { Picker } from '@/design/Picker'
import { useState } from 'react'
import { Notice } from '@/design/ui'
import { FileCategory } from '@/features/resources/UploadPanel'
import { fileUrl } from '@/features/resources/files'
import type { DocType } from '@/lib/types'
import { Action, useAdmin } from './shared'
import { idPart, type Material } from './api'

export type FileAction =
  | { kind: 'approve' | 'reject' | 'delete' | 'edit' | 'extract'; file: Material }
  | { kind: 'extract-all' | 'reindex' | 'link' }
export function MaterialActions({
  task,
  course,
  onClose,
  changed,
  track,
}: {
  task: FileAction
  course: string
  onClose: () => void
  changed: () => void
  track: () => void
}) {
  const { client, zh, message } = useAdmin()
  const file = 'file' in task ? task.file : undefined
  const [reason, setReason] = useState('')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [doc, setDoc] = useState<DocType>(file?.doc_type ?? 'other')
  const [week, setWeek] = useState(file?.week?.toString() ?? '')
  const prefix = '/admin/courses/' + idPart(course)
  const titles = {
    approve: zh ? '批准共享' : 'Approve material',
    reject: zh ? '驳回资料' : 'Reject material',
    delete: zh ? '永久删除' : 'Delete permanently',
    edit: zh ? '修改分类和周次' : 'Edit classification',
    extract: zh ? '重新提取试题' : 'Extract questions again',
    'extract-all': zh ? '重新提取全部试卷' : 'Re-extract all papers',
    reindex: zh ? '重建课程索引' : 'Rebuild course index',
    link: zh ? '添加资料链接' : 'Add a link',
  }
  const warning = {
    approve: zh ? '通过后，这份资料会在课程中共享。' : 'This file will be shared with the course.',
    reject: zh
      ? '驳回后该资料将停止共享，并移出检索索引。'
      : 'This removes the file from sharing and search.',
    delete: zh ? '将永久删除这份资料，无法撤销。' : 'This permanently deletes the material.',
    extract: zh
      ? '会先清除本卷已有的题目和截图，再启动提取。'
      : 'Existing questions and crops for this paper will be cleared before extraction.',
    'extract-all': zh
      ? '会清除本课程所有已通过试卷的题目和截图，再逐个提取。'
      : 'All approved papers will lose existing questions and crops before extraction.',
    reindex: zh
      ? '会重新处理本课程所有已通过的资料，可能产生模型费用。'
      : 'All approved files will be processed again. Model fees may apply.',
    link: zh ? '新增链接会直接共享给这门课。' : 'This link will be shared immediately.',
    edit: '',
  }
  const danger = ['reject', 'delete', 'extract', 'extract-all'].includes(task.kind)
  const unchanged = file && doc === file.doc_type && week === (file.week?.toString() ?? '')
  async function commit() {
    const path = '/admin/artifacts/' + file?.id
    switch (task.kind) {
      case 'link':
        await client.post(prefix + '/artifacts/url', {
          url: fileUrl(url),
          display_name: name.trim(),
          doc_type: doc,
        })
        break
      case 'approve':
        await client.patch(path + '/approve')
        break
      case 'reject':
        await client.patch(path + '/reject', { reason: reason.trim() })
        break
      case 'delete':
        await client.remove(path + '?course_id=' + idPart(course))
        break
      case 'edit': {
        if (doc !== task.file.doc_type) await client.patch(path + '/doc-type', { doc_type: doc })
        if (week !== (task.file.week?.toString() ?? '')) {
          try {
            await client.patch(path + '/week', { week: week ? Number(week) : null })
          } catch (e) {
            changed()
            throw e
          }
        }
        break
      }
      case 'reindex': {
        const r = await client.post<{ processed: number; chunks: number; errors: number }>(
          prefix + '/reindex',
        )
        const result = zh
          ? '索引处理 ' + r.processed + ' 份，生成 ' + r.chunks + ' 个片段，失败 ' + r.errors + ' 份。'
          : r.processed + ' processed · ' + r.chunks + ' chunks · ' + r.errors + ' errors'
        if (r.errors > 0) throw new Error(result)
        message(result)
        changed()
        return
      }
      case 'extract-all': {
        const result = await client.post<{ count: number }>(prefix + '/extract-all-questions')
        if (result.count > 0) track()
        message(zh ? '已提交 ' + result.count + ' 份试卷。' : result.count + ' papers queued.')
        return
      }
      case 'extract':
        await client.post(path + '/extract-questions')
        track()
        message(zh ? '已提交提取任务。' : 'Extraction queued.')
        return
    }
    message(zh ? '资料已更新。' : 'Materials updated.')
    changed()
  }
  return (
    <Action
      title={titles[task.kind]}
      label={task.kind === 'edit' ? (zh ? '保存' : 'Save') : titles[task.kind]}
      commit={commit}
      onClose={onClose}
      disabled={task.kind === 'link' ? !fileUrl(url) : task.kind === 'edit' && unchanged}
      danger={danger}
    >
      {file && <strong className="admin-text">{file.file_name}</strong>}
      <Notice tone={danger ? 'warning' : 'info'}>{warning[task.kind]}</Notice>
      {task.kind === 'reject' && (
        <label className="field">
          {zh ? '驳回原因（选填）' : 'Reason (optional)'}
          <textarea className="control" value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      {task.kind === 'link' && (
        <>
          <label className="field">
            {zh ? '链接' : 'Link'}
            <input
              className="control"
              type="url"
              placeholder="https://"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <label className="field">
            {zh ? '显示名称（选填）' : 'Display name (optional)'}
            <input className="control" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
        </>
      )}
      {(task.kind === 'edit' || task.kind === 'link') && (
        <label className="field">
          {zh ? '资料分类' : 'Category'}
          <FileCategory value={doc} set={setDoc} />
        </label>
      )}
      {task.kind === 'edit' && (
        <label className="field">
          {zh ? '课程周次' : 'Course week'}
          <Picker
            label={zh ? '课程周次' : 'Course week'}
            value={week}
            onChange={setWeek}
            options={[
              { value: '', label: zh ? '未指定' : 'Unspecified' },
              ...Array.from({ length: 10 }, (_, i) => ({
                value: String(i + 1),
                label: zh ? '第 ' + (i + 1) + ' 周' : 'Week ' + (i + 1),
              })),
            ]}
          />
        </label>
      )}
    </Action>
  )
}
