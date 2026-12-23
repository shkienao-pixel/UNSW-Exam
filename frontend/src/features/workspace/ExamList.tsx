'use client'
import Link from 'next/link'
import { CalendarPlus, ChevronRight, Download } from 'lucide-react'
import { CourseTitle } from '@/components/CourseTitle'
import { Button, Dialog, Tool } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { courseUrl } from '@/lib/navigation'
import { downloadCalendar, scheduleLabels, type Schedule } from './calendar'
import './exam-list.css'

export function ExamList({ exams, zone, close }: { exams: Schedule[]; zone: string; close: () => void }) {
  const zh = useLang().lang === 'zh'
  return (
    <Dialog className="exam-agenda" width={560} title={zh ? '考试安排' : 'Upcoming exams'} onClose={close}>
      <ol className="exam-dates">
        {exams.map((exam) => {
          const { course } = exam
          const { month, day, time, other, fullDate } = scheduleLabels(exam, zh, zone)
          return (
            <li key={course.id}>
              <span className="calendar-icon" aria-hidden>
                <span>{month}</span>
                <b>{day}</b>
              </span>
              <div className="exam-entry">
                <h3>{course.code}</h3>
                <CourseTitle course={course} />
                <time dateTime={exam.value}>
                  {fullDate}
                  <span>{time || (zh ? '开考时间待定' : 'Time to be confirmed')}</span>
                  {other && <span className="muted">{other}</span>}
                </time>
                <Link
                  prefetch={false}
                  className="today-link"
                  href={courseUrl(course.id, 'planner')}
                  aria-label={(zh ? '查看复习计划' : 'View study plan') + ' · ' + course.code}
                >
                  {zh ? '查看复习计划' : 'View study plan'} <ChevronRight size={14} />
                </Link>
              </div>
              <Tool
                label={(zh ? '下载考试日历' : 'Download exam') + ' · ' + course.code}
                onClick={() => downloadCalendar(exam)}
              >
                <CalendarPlus size={19} />
              </Tool>
            </li>
          )
        })}
      </ol>
      <Button className="primary" onClick={() => downloadCalendar(exams)}>
        <Download size={17} />
        {zh ? '下载全部考试日历 (.ics)' : 'Download all exams (.ics)'}
      </Button>
    </Dialog>
  )
}
