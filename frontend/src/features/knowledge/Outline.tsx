'use client'
import { ReadingMode, ReadingText, ReadingToggle } from '@/features/bilingual/Reading'
import { useMemo, useState } from 'react'
import { CalendarDays, ChevronRight, Circle, CircleCheck, RefreshCw } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { review } from '@/lib/http/review'
import { errorMessage } from '@/lib/http/client'
import { useResource } from '@/hooks/useResource'
import { useWorkspace } from '@/features/workspace/Workspace'
import type { OutlineNodeData as Node, ReviewNodeUpdate, ReviewSettings } from '@/lib/types'
import { Button, Dialog, Loading, Notice, Tool, Segments } from '@/design/ui'
import { applyProgress, completion, flattenTree, outlineOf, scheduleInput } from './outlineModel'
import { TopicEditor, Preferences, statuses, priorities } from './OutlineDialogs'
import ExamCountdown from '@/components/ExamCountdown'
import Reader from './Reader'
import './outline.css'

type Filter = 'all' | 'todo' | 'today'
type Modal = { mode: 'dates' } | { mode: 'cascade' | 'edit'; node: Node }
function Revision({ courseId, roots }: { courseId: string; roots: Node[] }) {
  const zh = useLang().lang === 'zh'
  const { guest } = useWorkspace()
  const list = useMemo(() => flattenTree(roots), [roots])
  const [modal, show] = useState<Modal | null>(null)
  const [filter, choose] = useState<Filter>('all')
  const [busy, saveBusy] = useState(false)
  const [failure, report] = useState('')
  const [collapsed, fold] = useState(new Set<string>())
  const key = guest ? null : courseId
  const dates = useResource(key, () => review.getSettings(courseId))
  const progress = useResource(key, () => review.getProgress(courseId))
  const map = useMemo(() => new Map(progress.data?.map((p) => [p.node_id, p])), [progress.data])
  const ready = !!progress.data
  const schedule = useResource(ready ? courseId : null, () =>
    review.getTodayPlan(courseId, scheduleInput(list, map)),
  )
  const today = new Set(schedule.data?.node_ids)
  const completed = (node: Node) => map.get(node.id)?.done === true
  const done = list.filter(completed).length
  const doneToday = list.filter((n) => today.has(n.id) && completed(n)).length
  const exam = dates.data?.exam_at
  const [allCollapsed, setAllCollapsed] = useState(false)
  function close() {
    show(null)
    report('')
  }
  function open(value: Modal) {
    report('')
    show(value)
  }
  async function save(updates: ReviewNodeUpdate[]) {
    if (busy || !ready) return
    saveBusy(true)
    report('')
    try {
      const result = await review.saveProgress(courseId, updates)
      if (!result.ok || result.updated !== updates.length)
        throw new Error(zh ? '部分进度未保存，请重试。' : 'Incomplete save. Please retry.')
      progress.mutate((rows) => applyProgress(courseId, rows, updates))
      close()
    } catch (e) {
      report(errorMessage(e))
    } finally {
      saveBusy(false)
    }
  }
  function setDone(node: Node, done: boolean) {
    if (done && node.children.length) open({ mode: 'cascade', node })
    else void save(completion(list, map, node, done, false))
  }
  function edit(update: ReviewNodeUpdate, node: Node) {
    const related = update.done
      ? completion(list, map, node, true, false).filter((u) => u.node_id !== update.node_id)
      : []
    void save([update, ...related])
  }
  function saveDates(value: ReviewSettings) {
    dates.mutate(value)
    close()
    void schedule.refresh()
  }
  function toggle(node: Node) {
    fold((current) => {
      const next = new Set(current)
      if (next.has(node.id)) next.delete(node.id)
      else next.add(node.id)
      return next
    })
  }
  const remaining =
    filter === 'today' ? list.filter((n) => today.has(n.id)) : list.filter((n) => !completed(n))
  function renderRow(node: Node, nested: boolean) {
    const current = map.get(node.id)
    const checked = !!current?.done
    const status = current?.status
    const label = zh ? '查看学习设置' : 'Edit topic'
    const children = nested && node.children.length ? flattenTree(node.children) : []
    const expanded = !collapsed.has(node.id)
    return (
      <li key={node.id}>
        <div className="topic-row">
          <Tool
            role="checkbox"
            aria-checked={checked}
            label={node.title}
            disabled={busy || !ready}
            onClick={() => setDone(node, !checked)}
          >
            {checked ? <CircleCheck size={21} /> : <Circle size={21} />}
          </Tool>
          <button
            className="topic-title"
            disabled={!ready || busy}
            type="button"
            title={label}
            onClick={() => open({ mode: 'edit', node })}
          >
            <span>
              <ReadingText text={node.title} translations={node.translations} />
            </span>
            <span className="fine cluster">
              {today.has(node.id) && <span className="pill">{zh ? '今天' : 'Today'}</span>}
              {current?.priority && (
                <span className={'topic-' + current.priority}>
                  {(zh ? '优先级' : 'Priority · ') + priorities[current.priority][zh ? 0 : 1]}
                </span>
              )}
              {current?.estimate_minutes ? <span>{current.estimate_minutes} min</span> : null}
              {status && status !== 'not_started' && <span>{statuses[status]?.[zh ? 0 : 1]}</span>}
            </span>
          </button>
          {children.length > 0 && (
            <>
              <span className="fine">
                {children.filter(completed).length} / {children.length}
              </span>
              <Tool
                label={(expanded ? (zh ? '收起' : 'Collapse ') : zh ? '展开' : 'Expand ') + node.title}
                aria-expanded={expanded}
                onClick={() => toggle(node)}
              >
                <ChevronRight size={17} />
              </Tool>
            </>
          )}
        </div>
        {expanded && children.length > 0 && <ul>{node.children.map((child) => renderRow(child, true))}</ul>}
      </li>
    )
  }
  const selected = filter === 'all' ? roots : remaining
  return (
    <div className="stack">
      {guest ? (
        <Notice tone="info">{zh ? '登录后可记录学习进度。' : 'Sign in to track progress.'}</Notice>
      ) : (
        <>
          <section className="panel inset stack">
            <div className="spread">
              <h2 className="section-title">
                {zh ? '复习进度' : 'Progress'} · {done} / {list.length}
              </h2>
              <Button className="small" disabled={!dates.data} onClick={() => open({ mode: 'dates' })}>
                <CalendarDays size={16} />
                {zh ? '设置时间' : 'Dates'}
              </Button>
            </div>
            <progress
              className="meter"
              aria-label={zh ? '总体进度' : 'Progress'}
              max={list.length}
              value={done}
            />
            <div className="spread">
              <span className="fine">
                {exam
                  ? (zh ? '个人考试时间（本地） · ' : 'Personal exam (local) · ') +
                    new Date(exam).toLocaleString(zh ? 'zh-CN' : 'en-AU', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })
                  : zh
                    ? '按复习时间安排每日任务'
                    : 'Set dates to pace your study'}
              </span>
              <div className="cluster">
                <button className="action-link" onClick={() => choose('today')}>
                  {zh ? '今天已完成 ' : 'Today '}
                  {doneToday} / {today.size}
                </button>
                <Tool
                  label={zh ? '更新今日任务' : 'Refresh tasks'}
                  onClick={schedule.refresh}
                  disabled={!ready || schedule.loading}
                >
                  <RefreshCw size={16} />
                </Tool>
              </div>
            </div>
            {exam && <ExamCountdown examDate={exam} />}
            {dates.error && (
              <Notice>
                {dates.error}{' '}
                <button className="action-link" onClick={dates.refresh}>
                  {zh ? '重新加载时间' : 'Retry dates'}
                </button>
              </Notice>
            )}
            {schedule.error && (
              <Notice>
                {schedule.error}{' '}
                <button className="action-link" onClick={schedule.refresh}>
                  {zh ? '重试' : 'Retry'}
                </button>
              </Notice>
            )}
          </section>
          {progress.error && (
            <Notice>
              {progress.error}{' '}
              <button className="action-link" onClick={progress.refresh}>
                {zh ? '重新加载进度' : 'Retry progress'}
              </button>
            </Notice>
          )}
        </>
      )}
      <div className="spread">
        {!guest && (
          <Segments<Filter>
            label={zh ? '大纲筛选' : 'Filter topics'}
            options={[
              ['all', zh ? '全部' : 'All'],
              ['todo', zh ? '未完成' : 'To do'],
              ['today', zh ? '今日任务' : 'Today'],
            ]}
            value={filter}
            onChange={choose}
          />
        )}
        <div className="cluster">
          <ReadingToggle />
          {filter === 'all' && (
            <Button
              className="small"
              onClick={() => {
                fold(allCollapsed ? new Set() : new Set(list.map((n) => n.id)))
                setAllCollapsed(!allCollapsed)
              }}
            >
              {allCollapsed ? (zh ? '全部展开' : 'Expand all') : zh ? '全部收起' : 'Collapse all'}
            </Button>
          )}
        </div>
      </div>
      {!modal && <Notice>{failure}</Notice>}
      {progress.loading || (filter === 'today' && schedule.loading) ? (
        <Loading />
      ) : selected.length ? (
        <ul className="panel outline-tree">{selected.map((node) => renderRow(node, filter === 'all'))}</ul>
      ) : (
        <Notice tone="info">{zh ? '当前没有待办事项。' : 'No tasks in this view.'}</Notice>
      )}
      {modal?.mode === 'dates' && dates.data && (
        <Preferences settings={dates.data} onClose={close} onSave={saveDates} />
      )}
      {modal?.mode === 'edit' && (
        <TopicEditor
          current={map.get(modal.node.id)}
          courseId={courseId}
          node={modal.node}
          busy={busy}
          error={failure}
          onClose={close}
          onSave={(update) => edit(update, modal.node)}
        />
      )}
      {modal?.mode === 'cascade' && (
        <Dialog busy={busy} title={zh ? '一并完成子项？' : 'Mark subtopics complete too?'} onClose={close}>
          <p>{modal.node.title}</p>
          <Notice>{failure}</Notice>
          <div className="sheet-actions">
            <Button disabled={busy} onClick={() => void save(completion(list, map, modal.node, true, false))}>
              {zh ? '只完成本项' : 'Just this topic'}
            </Button>
            <Button
              className="primary"
              busy={busy}
              onClick={() => void save(completion(list, map, modal.node, true, true))}
            >
              {zh ? '全部完成' : 'Include subtopics'}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

export default function Outline({ courseId, raw }: { courseId: string; raw: unknown }) {
  const roots = useMemo(() => outlineOf(raw), [raw])
  return roots.length ? (
    <ReadingMode key={courseId} courseId={courseId}>
      <Revision courseId={courseId} roots={roots} />
    </ReadingMode>
  ) : (
    <Reader raw={raw} courseId={courseId} />
  )
}
