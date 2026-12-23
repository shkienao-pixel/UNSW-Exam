'use client'
import { ReadingMode, ReadingText, ReadingToggle } from '@/features/bilingual/Reading'
import Link from 'next/link'
import { useState, useEffect, useRef } from 'react'
import {
  BookOpen,
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  ChevronDown,
  Circle,
  CircleCheck,
  FileText,
  LoaderCircle,
  Trophy,
} from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { useResource } from '@/hooks/useResource'
import { useAuth } from '@/lib/auth-context'
import { planner } from '@/lib/http/review'
import { errorMessage } from '@/lib/http/client'
import type { PlannerDay, PlannerPlan } from '@/lib/types'
import { ReviewLink } from '@/features/mistakes/ReviewLink'
import { useWorkspace } from '@/features/workspace/Workspace'
import { plannedExam, scheduleLabels, downloadCalendar } from '@/features/workspace/calendar'
import { Blank, Button, Loading, Notice, PageHead, Tool } from '@/design/ui'
import { dayLabel, dayStats, setCompletion, taskDestination, type TaskType } from './plan'
import './planner.css'

type Toggle = (type: TaskType, id: string, done: boolean) => Promise<void>
function Task({
  courseId,
  title,
  topic,
  id,
  done,
  kind,
  toggle,
}: {
  courseId: string
  title: string
  topic?: string
  id: string
  done: boolean
  kind: TaskType
  toggle: Toggle
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const { guest } = useWorkspace()
  const zh = useLang().lang === 'zh'
  const target = taskDestination(courseId, kind, title, topic, zh)
  async function change() {
    if (saving || guest) return
    setSaving(true)
    setError('')
    try {
      await toggle(kind, id, !done)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="plan-task-row">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        disabled={saving || guest}
        onClick={change}
        className="plan-task"
      >
        {saving ? (
          <LoaderCircle size={21} className="animate-spin" />
        ) : done ? (
          <CircleCheck size={21} />
        ) : (
          <Circle size={21} />
        )}
        <span>
          <ReadingText text={title} />
        </span>
        {topic && !/^\s*(?:week|wk|w)\s*\d+\s*$/i.test(topic) && <small className="fine">{topic}</small>}
      </button>
      {!guest && (
        <Link href={target.href} className="plan-go" prefetch={false}>
          {target.label} <ChevronRight size={13} aria-hidden />
        </Link>
      )}
      <Notice>{error}</Notice>
    </div>
  )
}
function TaskGroup({
  courseId,
  day,
  toggle,
}: {
  courseId: string
  day: PlannerDay | NonNullable<PlannerPlan['completed']>
  toggle: Toggle
}) {
  const history = !('date' in day)
  const current = !history && day.is_today
  const zh = useLang().lang === 'zh'
  const [open, setOpen] = useState(current)
  const { complete, done, total } = dayStats(day)
  return (
    <section className={'plan-day' + (current ? ' current' : '')}>
      <h2>
        <button type="button" onClick={() => setOpen(!open)} className="plan-head" aria-expanded={open}>
          <span className="cluster">
            <strong>
              {history
                ? zh
                  ? '此前完成的任务'
                  : 'Previously completed'
                : day.is_today
                  ? zh
                    ? '今天'
                    : 'Today'
                  : zh
                    ? '第 ' + day.day_number + ' 天'
                    : 'Day ' + day.day_number}
            </strong>
            {!history && (
              <time className="fine" dateTime={day.date}>
                {dayLabel(day.date, zh)}
              </time>
            )}
          </span>
          <span className="cluster">
            {complete && !history && <CircleCheck size={18} />}
            {history ? total : total ? done + ' / ' + total : '—'}
            <ChevronDown size={17} />
          </span>
        </button>
      </h2>
      {open && (
        <div className="plan-tasks">
          {!!day.knowledge_points.length && (
            <>
              <h3 className="cluster fine">
                <BookOpen size={15} />
                {zh ? '知识点' : 'Topics'}
              </h3>
              {day.knowledge_points.map((kp) => (
                <Task courseId={courseId} key={'k' + kp.id} {...kp} kind="kp" toggle={toggle} />
              ))}
            </>
          )}
          {!!day.papers.length && (
            <>
              <h3 className="cluster fine">
                <FileText size={15} />
                {zh ? '试卷' : 'Papers'}
              </h3>
              {day.papers.map((paper) => (
                <Task courseId={courseId} key={'p' + paper.id} {...paper} kind="paper" toggle={toggle} />
              ))}
            </>
          )}
          {complete && current && (
            <p className="plan-won">
              <CircleCheck size={16} />
              {zh ? '今天的 ' + total + ' 项任务已完成。' : 'All ' + total + ' tasks done for today.'}
            </p>
          )}
          {!total && (
            <p className="fine">
              {zh
                ? '自由复习，可以回顾错题或练习闪卡。'
                : 'Open study time. Revisit your mistakes or practise with flashcards.'}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
function Progress({ plan, courseId }: { plan: PlannerPlan; courseId: string }) {
  const zh = useLang().lang === 'zh'
  const { done_kp, done_paper, total_kp, total_paper } = plan.stats
  const total = total_kp + total_paper
  const value = total ? Math.min(100, Math.round((100 * (done_kp + done_paper)) / total)) : 0
  return (
    <section className="panel plan-progress inset" aria-label={zh ? '全部任务进度' : 'Overall progress'}>
      <div className="plan-ring">
        <svg viewBox="0 0 88 88" aria-hidden="true">
          <circle cx="44" cy="44" r="39" stroke="var(--hover)" />
          <circle
            cx="44"
            cy="44"
            r="39"
            pathLength="100"
            stroke="var(--blue)"
            strokeDasharray={value + ' 100'}
            strokeLinecap={value ? 'round' : 'butt'}
          />
        </svg>
        <b>{value}%</b>
      </div>
      <div className="stack">
        {(
          [
            [zh ? '知识点' : 'Topics', done_kp, total_kp],
            [zh ? '试卷' : 'Papers', done_paper, total_paper],
          ] as const
        ).map(([name, done, n]) => (
          <div key={name}>
            <div className="spread">
              <strong>{name}</strong>
              <span className="fine">
                {done} / {n}
              </span>
            </div>
            <progress className="meter" value={done} max={n || 1} aria-label={name} />
          </div>
        ))}
      </div>
      <ReviewLink courseId={courseId} />
    </section>
  )
}

export default function Planner({ courseId }: { courseId: string }) {
  const zh = useLang().lang === 'zh'
  const { guest, mine } = useWorkspace()
  const { user } = useAuth()
  const preference =
    !guest && user ? 'exam:reading:plan:v1:' + JSON.stringify([user.id, courseId]) : undefined
  const {
    data: plan,
    loading,
    error,
    refresh,
    mutate,
  } = useResource(courseId, () => planner.getPlan(courseId))
  const writes = useRef(0)
  const redistribute = useRef(false)
  useEffect(() => {
    if (!plan?.today) return
    function update() {
      if (writes.current) redistribute.current = true
      else void refresh()
    }
    const now = new Date()
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const timer = window.setTimeout(update, midnight.getTime() - now.getTime() + 1000)
    return () => window.clearTimeout(timer)
  }, [plan?.today, refresh])
  const toggle: Toggle = async (kind, id, done) => {
    writes.current++
    mutate((prev) => setCompletion(prev, kind, id, done))
    try {
      const result = await planner.toggle(courseId, kind, id, done)
      if (!result.ok) throw new Error(zh ? '进度保存失败' : 'Could not save progress')
      if (
        !done &&
        plan?.completed?.[kind === 'kp' ? 'knowledge_points' : 'papers'].some((item) => item.id === id)
      )
        redistribute.current = true
    } catch (e) {
      mutate((prev) => setCompletion(prev, kind, id, !done))
      throw e
    } finally {
      writes.current--
      if (!writes.current && redistribute.current) {
        redistribute.current = false
        void refresh()
      }
    }
  }
  if (!plan && loading) return <Loading />
  const exam = plan?.exam_date?.slice(0, 10)
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const date =
    exam &&
    plannedExam(
      mine.find((c) => c.id === courseId),
      exam,
      zone,
    )
  const labels = date && !date.dayOnly ? scheduleLabels(date, zh, zone) : null
  const scheduled = plan?.days?.some((day) => dayStats(day).total > 0)
  const today = scheduled ? plan?.days.find((day) => day.is_today) : null
  const later = scheduled && plan ? plan.days.filter((day) => !day.is_today) : []
  const finished =
    plan &&
    plan.stats?.total_kp + plan.stats?.total_paper > 0 &&
    plan.stats.done_kp >= plan.stats.total_kp &&
    plan.stats.done_paper >= plan.stats.total_paper
  return (
    <ReadingMode key={preference ?? courseId} courseId={courseId} preferenceKey={preference}>
      <PageHead
        title={zh ? '复习计划' : 'Study plan'}
        detail={
          date && labels ? (
            <time className="plan-exam" dateTime={date.value}>
              <span>
                {zh ? '考试 · ' : 'Exam · '}
                {labels.date} · {labels.time}
              </span>
              {labels.other && <span>{labels.other}</span>}
            </time>
          ) : (
            exam && (zh ? '考试日期 · ' : 'Exam · ') + dayLabel(exam, zh, true)
          )
        }
      >
        {exam && plan && (
          <div className="plan-actions">
            {plan.blueprint_exists && <ReadingToggle />}
            <span className="pill">
              {exam === plan.today ? (
                zh ? (
                  '今天考试'
                ) : (
                  'Exam today'
                )
              ) : exam < plan.today ? (
                zh ? (
                  '考试日期已过'
                ) : (
                  'Exam date passed'
                )
              ) : (
                <>
                  {zh
                    ? '可复习 ' + plan.remaining_days + ' 天'
                    : plan.remaining_days + (plan.remaining_days === 1 ? ' day left' : ' days left')}
                  <span className="days-detail">{zh ? '（含今天）' : ' to study, including today'}</span>
                </>
              )}
            </span>
            {date && (
              <Tool
                label={zh ? '下载考试日历文件 (.ics)' : 'Download exam calendar (.ics)'}
                onClick={() => downloadCalendar(date)}
              >
                <CalendarPlus size={18} />
              </Tool>
            )}
          </div>
        )}
      </PageHead>
      {!plan || error ? (
        <Blank title={zh ? '无法加载计划' : 'Unable to load plan'} detail={error}>
          <Button onClick={refresh}>{zh ? '重试' : 'Retry'}</Button>
        </Blank>
      ) : !plan.blueprint_exists ? (
        <Blank
          icon={CalendarDays}
          title={zh ? '课程复习计划尚未发布' : 'This plan is not available yet'}
          detail={
            zh
              ? '先用闪卡回想知识点，再重练错题。课程发布每日任务后，你也可以在这里查看。'
              : 'Start with flashcards, then retry any mistakes. Daily tasks will appear here once published.'
          }
        >
          <ReviewLink courseId={courseId} />
        </Blank>
      ) : (
        <div className="stack">
          {guest && (
            <Notice tone="info">
              {zh ? '访客可以预览计划，登录后可记录进度。' : 'Sign in to track progress.'}
            </Notice>
          )}
          {exam && today && (
            <div className="panel plan-days plan-today">
              <TaskGroup courseId={courseId} day={today} key={today.date} toggle={toggle} />
            </div>
          )}
          <Progress plan={plan} courseId={courseId} />
          {!exam ? (
            <Blank
              icon={CalendarDays}
              title={zh ? '待设置考试日期' : 'Exam date pending'}
              detail={
                zh
                  ? '课程管理员设置日期后会自动安排每天的任务。'
                  : 'The schedule will appear when an administrator sets the date.'
              }
            />
          ) : (
            <>
              {finished && (
                <Notice tone="success">
                  <Trophy size={16} /> {zh ? '已完成全部复习任务。' : 'All tasks complete.'}
                </Notice>
              )}
              {later.length > 0 && (
                <div className="panel plan-days">
                  {later.map((day) => (
                    <TaskGroup courseId={courseId} day={day} key={day.date} toggle={toggle} />
                  ))}
                </div>
              )}
              {!scheduled && !finished && (
                <Blank icon={CalendarDays} title={zh ? '暂时没有安排' : 'No tasks scheduled'} />
              )}
              {plan.completed &&
                plan.completed.knowledge_points.length + plan.completed.papers.length > 0 && (
                  <div className="panel plan-days">
                    <TaskGroup courseId={courseId} day={plan.completed} toggle={toggle} />
                  </div>
                )}
            </>
          )}
        </div>
      )}
    </ReadingMode>
  )
}
