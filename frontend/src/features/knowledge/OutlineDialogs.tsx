'use client'
import { Picker } from '@/design/Picker'
import { useState } from 'react'
import Link from 'next/link'
import { Dialog, Button, Notice } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { useDock } from '@/features/windows/Dock'
import { courseUrl } from '@/lib/navigation'
import type {
  OutlineNodeData,
  ReviewNodeProgress,
  ReviewNodeUpdate,
  ReviewPriority,
  ReviewSettings,
  ReviewStatus,
} from '@/lib/types'
import { review } from '@/lib/http/review'
import { errorMessage } from '@/lib/http/client'
import { DateTimeField } from '@/design/DateTimeField'
import { statusUpdate } from './outlineModel'

export const statuses: { [k in ReviewStatus]: [string, string] } = {
  not_started: ['未开始', 'Not started'],
  learned: ['已学习', 'Learned'],
  review_due: ['需复习', 'Review due'],
  mastered: ['已掌握', 'Mastered'],
}
export const priorities: { [k in ReviewPriority]: [string, string] } = {
  high: ['高', 'High'],
  medium: ['中', 'Medium'],
  low: ['低', 'Low'],
}

export function Preferences({
  settings,
  onClose,
  onSave,
}: {
  settings: ReviewSettings
  onClose: () => void
  onSave: (value: ReviewSettings) => void
}) {
  const zh = useLang().lang === 'zh'
  const [start, setStart] = useState(settings.review_start_at ?? '')
  const [end, setEnd] = useState(settings.exam_at ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const invalid = !!(start && end && Date.parse(start) >= Date.parse(end))
  async function save() {
    if (invalid || busy) return
    setBusy(true)
    setError('')
    try {
      const value = await review.saveSettings(
        settings.course_id,
        start ? new Date(start).toISOString() : null,
        end ? new Date(end).toISOString() : null,
      )
      if (value.course_id !== settings.course_id)
        throw new Error(zh ? '无法确认设置' : 'Settings could not be verified')
      onSave(value)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog title={zh ? '个人复习时间' : 'Review dates'} onClose={onClose} busy={busy}>
      <p className="fine">
        {zh
          ? '用于计算大纲中的每日任务。课程公布的考试日期保持不变。'
          : 'These dates set the pace for your outline. The course exam date stays the same.'}
      </p>
      <DateTimeField label={zh ? '开始复习' : 'Start studying'} value={start} onChange={setStart} />
      <DateTimeField label={zh ? '考试时间' : 'Exam time'} value={end} onChange={setEnd} />
      <Notice>{invalid ? (zh ? '开始复习的时间应早于考试。' : 'Start before the exam.') : error}</Notice>
      <div className="sheet-actions">
        <Button disabled={busy} onClick={onClose}>
          {zh ? '取消' : 'Cancel'}
        </Button>
        <Button className="primary" busy={busy} disabled={invalid} onClick={save}>
          {zh ? '保存' : 'Save'}
        </Button>
      </div>
    </Dialog>
  )
}

export function TopicEditor({
  courseId,
  node,
  current,
  busy,
  error,
  onClose,
  onSave,
}: {
  courseId: string
  node: OutlineNodeData
  current?: ReviewNodeProgress
  busy: boolean
  error: string
  onClose: () => void
  onSave: (value: ReviewNodeUpdate) => void
}) {
  const zh = useLang().lang === 'zh'
  const [priority, choose] = useState(current?.priority ?? '')
  const [status, set] = useState<ReviewStatus>(current?.status ?? 'not_started')
  const [time, change] = useState(current?.estimate_minutes?.toString() ?? '')
  const { showAsk } = useDock().ask
  function submit() {
    const update: ReviewNodeUpdate =
      status !== (current?.status ?? 'not_started') ? statusUpdate(node.id, status) : { node_id: node.id }
    if (priority !== (current?.priority ?? ''))
      update.priority = priority ? (priority as ReviewPriority) : null
    if (time !== (current?.estimate_minutes?.toString() ?? ''))
      update.estimate_minutes = time ? Number(time) : null
    if (Object.keys(update).length === 1) onClose()
    else onSave(update)
  }
  return (
    <Dialog title={node.title} onClose={onClose} busy={busy}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="cluster outline-fields">
          <label className="field">
            {zh ? '学习状态' : 'Status'}
            <Picker<ReviewStatus>
              label={zh ? '学习状态' : 'Status'}
              value={status}
              onChange={set}
              options={Object.entries(statuses).map(([id, pair]) => ({
                value: id as ReviewStatus,
                label: pair[zh ? 0 : 1],
              }))}
            />
          </label>
          <label className="field">
            {zh ? '优先级' : 'Priority'}
            <Picker<string>
              label={zh ? '优先级' : 'Priority'}
              value={priority}
              onChange={choose}
              options={[
                { value: '', label: zh ? '未设置' : 'None' },
                ...Object.entries(priorities).map(([id, pair]) => ({ value: id, label: pair[zh ? 0 : 1] })),
              ]}
            />
          </label>
          <label className="field">
            {zh ? '预计分钟' : 'Minutes'}
            <input
              className="control"
              type="number"
              min={1}
              max={300}
              step={1}
              value={time}
              onChange={(e) => change(e.target.value)}
            />
          </label>
        </div>
        {current?.next_review_at && current.status !== 'mastered' && (
          <p className="fine">
            {zh ? '下次复习 · ' : 'Next review · '}
            {new Date(current.next_review_at).toLocaleDateString(zh ? 'zh-CN' : 'en-AU')}
          </p>
        )}
        <div className="cluster">
          <Link className="btn small" href={courseUrl(courseId)}>
            {zh ? '闪卡' : 'Cards'}
          </Link>
          <Link className="btn small" href={courseUrl(courseId, 'quiz') + '&mode=mock'}>
            {zh ? '模拟题' : 'Mock exams'}
          </Link>
          <Link className="btn small" href={courseUrl(courseId, 'course-summary')}>
            {zh ? '知识总结' : 'Guide'}
          </Link>
          <Button
            className="small"
            onClick={() => {
              onClose()
              showAsk({ courseId, kind: 'topic', text: (zh ? '请解释一下' : 'Please explain ') + node.title })
            }}
          >
            {zh ? '问 AI' : 'Ask AI'}
          </Button>
        </div>
        <Notice>{error}</Notice>
        <div className="sheet-actions">
          <Button disabled={busy} onClick={onClose}>
            {zh ? '取消' : 'Cancel'}
          </Button>
          <Button busy={busy} type="submit" className="primary">
            {zh ? '保存' : 'Save'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
