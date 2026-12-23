'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  CalendarPlus,
  ChevronRight,
  BookOpenText,
  PencilLine,
  CircleCheck,
  ListChecks,
} from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { useLang } from '@/lib/i18n'
import { FEATURES, courseUrl } from '@/lib/navigation'
import type { Course } from '@/lib/types'
import { useResource } from '@/hooks/useResource'
import { planner } from '@/lib/http/review'
import { dayStats, taskDestination } from '@/features/planner/plan'
import { ReviewLink } from '@/features/mistakes/ReviewLink'
import { Tool } from '@/design/ui'
import { lastView, lastDeck, roundLength, lastPaper, continueLink } from './recent'
import { upcomingExams, scheduleLabels, downloadCalendar, type Schedule as Exam } from './calendar'
import { ExamList } from './ExamList'
import './today.css'

function Schedule({ exams, zone }: { exams: Exam[]; zone: string }) {
  const [expanded, expand] = useState(false)
  const exam = exams[0]
  const zh = useLang().lang === 'zh'
  const { day, month, weekday, date, time, other } = scheduleLabels(exam, zh, zone)
  const course = exam.course
  return (
    <div className="today-schedule">
      <div className="today-exam">
        <span className="calendar-icon" aria-hidden>
          <span>{month}</span>
          <b>{day}</b>
        </span>
        <span className="today-copy">
          <span className="today-kicker">
            {zh ? '下一场考试' : 'Next exam'} · {course.code}
          </span>
          <time
            dateTime={exam.value}
            className="today-main"
            aria-label={[date, time, other].filter(Boolean).join(', ')}
          >
            <span>
              {weekday}
              {time && ' · ' + time}
            </span>
            {other && <span className="local-exam">{other}</span>}
          </time>
          <span className="today-choices">
            <Link
              className="today-link schedule-link"
              aria-label={(zh ? '查看复习计划' : 'View study plan') + ' · ' + course.code}
              href={courseUrl(course.id, 'planner')}
              prefetch={false}
            >
              {zh ? '查看复习计划' : 'View study plan'} <ChevronRight size={14} />
            </Link>
            <ReviewLink courseId={course.id} compact />
            {exams.length > 1 && (
              <button
                type="button"
                className="today-link agenda-link"
                aria-haspopup="dialog"
                onClick={() => expand(true)}
              >
                {zh ? '全部 ' + exams.length + ' 场' : 'All ' + exams.length + ' exams'}{' '}
                <ChevronRight size={14} />
              </button>
            )}
          </span>
        </span>
      </div>
      <Tool
        className="calendar-download"
        label={zh ? '下载考试日历文件 (.ics)' : 'Download exam calendar (.ics)'}
        onClick={() => downloadCalendar(exam)}
      >
        <CalendarPlus size={19} />
      </Tool>
      {expanded && <ExamList exams={exams} zone={zone} close={() => expand(false)} />}
    </div>
  )
}
function PlanResume({ course, day, user }: { course: Course; day: string; user: string }) {
  const zh = useLang().lang === 'zh'
  const { data, error, refresh } = useResource(JSON.stringify([user, course.id, day]), () =>
    planner.getPlan(course.id),
  )
  useEffect(() => {
    const sync = () => void refresh()
    window.addEventListener('focus', sync)
    return () => window.removeEventListener('focus', sync)
  }, [refresh])
  const current = !error && data?.blueprint_exists ? data.days.find((d) => d.is_today) : null
  const stats = current && dayStats(current)
  const topic = current?.knowledge_points.find((item) => !item.done)
  const paper = current?.papers.find((item) => !item.done)
  const next = topic
    ? taskDestination(course.id, 'kp', topic.title, topic.topic, zh)
    : paper
      ? taskDestination(course.id, 'paper', paper.title, undefined, zh)
      : null
  const Icon = stats?.complete ? CircleCheck : ListChecks
  const title = stats?.complete
    ? zh
      ? '今天的任务已完成'
      : 'All done for today'
    : (next?.label ?? (zh ? '查看复习计划' : 'View study plan'))
  return (
    <div className={'today-start plan-resume' + (stats?.complete ? ' finished' : '')}>
      <span className="today-symbol" aria-hidden>
        <Icon size={27} />
      </span>
      <div className="today-copy">
        <span className="today-kicker">
          {zh ? '今日复习' : 'Today'} · {course.code}
        </span>
        <div className="today-main">
          {stats?.complete ? (
            <span>{title}</span>
          ) : (
            <Link
              className="action-link"
              prefetch={false}
              href={next?.href ?? courseUrl(course.id, 'planner')}
            >
              {title} <ArrowRight size={15} />
            </Link>
          )}
          {!!stats?.total && (
            <span className="today-place">
              {stats.done} / {stats.total}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
function Continue({
  courses,
  user,
  initial,
  planDay,
}: {
  courses: Course[]
  user: string
  initial: Course
  planDay?: string
}) {
  const { lang, t } = useLang()
  const zh = lang === 'zh'
  const place = lastView(user, courses)
  const course = courses.find((c) => c.id === place?.courseId) ?? initial
  if (!place)
    return (
      <div className="today-start">
        <span className="today-symbol" aria-hidden>
          <BookOpenText size={27} />
        </span>
        <div className="today-copy">
          <p className="today-kicker">
            {zh ? '开始复习' : 'Start studying'} · {course.code}
          </p>
          <div className="today-jump">
            <Link href={courseUrl(course.id, 'quiz')} prefetch={false}>
              {zh ? '历年真题' : 'Past papers'} <ArrowRight size={15} />
            </Link>
            <Link href={courseUrl(course.id, 'flashcards')} prefetch={false}>
              {zh ? '练闪卡' : 'Flashcards'} <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </div>
    )
  if (place.view === 'planner' && planDay && course.exam_date)
    return <PlanResume course={course} user={user} day={planDay} />
  const feature = FEATURES.find((f) => f.view === place.view)!
  const deck = place.view === 'flashcards' ? lastDeck(user, course.id) : null
  const paper = place.view === 'quiz' ? lastPaper(user, course.id, place.mode) : null
  const title =
    place.mode === 'outline'
      ? zh
        ? '复习大纲'
        : 'Revision outline'
      : place.mode === 'practice'
        ? zh
          ? '随堂练习'
          : 'Practice quiz'
        : place.mode === 'mock'
          ? zh
            ? '模拟试卷'
            : 'Mock exams'
          : place.mode === 'past'
            ? zh
              ? '历年真题'
              : 'Past papers'
            : t(feature.labelKey)
  const progress = deck ? deck.index / roundLength(deck) : 0
  return (
    <Link prefetch={false} className="today-start can-resume" href={continueLink(place, paper)}>
      <span className="today-symbol" aria-hidden>
        {deck && (
          <svg viewBox="0 0 60 60" className="continue-ring">
            <circle cx="30" cy="30" r="27" />
            {progress > 0 && (
              <circle
                cx="30"
                cy="30"
                r="27"
                pathLength="100"
                strokeDasharray="100"
                strokeDashoffset={100 - progress * 100}
              />
            )}
          </svg>
        )}
        {paper === null ? (
          <svg className="resume-play" viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 5.6c0-1.8 1.8-2.7 3.3-1.8l10.3 6.4c1.5.9 1.5 2.7 0 3.6L9.3 20.2C7.8 21.1 6 20.2 6 18.4Z" />
          </svg>
        ) : (
          <PencilLine size={22} />
        )}
      </span>
      <span className="today-copy">
        <span className="today-kicker">
          {paper !== null ? (zh ? '继续答题' : 'Continue paper') : zh ? '继续学习' : 'Continue studying'} ·{' '}
          {course.code}
        </span>
        <span className="today-main">
          {title}{' '}
          {deck && (
            <span className="today-place">
              {deck.index + 1} / {roundLength(deck)}
            </span>
          )}
        </span>
      </span>
      <span className="today-forward">
        <ArrowRight size={18} />
      </span>
    </Link>
  )
}
export function StudyToday({ courses }: { courses: Course[] }) {
  const { user } = useAuth()
  const zh = useLang().lang === 'zh'
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const refresh = () => setNow(new Date())
    const clock = window.setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(clock)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  if (!courses.length || !user) return null
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const exams = upcomingExams(courses, now, zone)
  const exam = exams[0]
  const lead = exam?.course ?? courses[0]
  return (
    <section
      aria-label={zh ? '今日复习' : 'Today'}
      className={'study-today panel' + (exam ? ' with-exam' : '')}
    >
      <Continue
        courses={courses}
        user={user.id}
        initial={lead}
        planDay={exam ? zone + now.toDateString() : undefined}
      />
      {exam && <Schedule exams={exams} zone={zone} />}
    </section>
  )
}
