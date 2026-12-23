import type { Course } from '@/lib/types'
import { courseTitle, handbook } from '@/lib/course-names'

import { campusZone, validDay } from '@/design/dates'
export function scheduledExam(course: Course) {
  const value = course.exam_date?.trim()
  if (!value) return null
  const instant = new Date(value)
  if (!Number.isFinite(instant.getTime())) return null
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
  if (dayOnly && !validDay(value)) return null
  const campus = Object.hasOwn(handbook, course.code.replace(/[^a-z0-9]/gi, '').toUpperCase())
  return { course, value, instant, dayOnly, campus }
}
export type Schedule = NonNullable<ReturnType<typeof scheduledExam>>
function dayIn(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const pick = (type: string) => parts.find((p) => p.type === type)?.value
  return pick('year') + '-' + pick('month') + '-' + pick('day')
}
// Only combine a planner date with the course timestamp if both describe the same
// device-local day. A changed or date-only plan must not inherit a stale start time.
export function plannedExam(course: Course | undefined, day: string, deviceZone: string) {
  const exam = course && scheduledExam(course)
  if (!exam) return null
  const local = exam.dayOnly ? exam.value : dayIn(exam.instant, deviceZone)
  return local === day ? exam : null
}
export function upcomingExams(courses: Course[], now: Date, zone: string) {
  return courses
    .map(scheduledExam)
    .filter(
      (item): item is Schedule =>
        !!item &&
        (item.dayOnly ? item.value >= dayIn(now, item.campus ? campusZone : zone) : item.instant > now),
    )
    .sort((a, b) => a.instant.getTime() - b.instant.getTime())
}
export function nextExam(courses: Course[], now: Date, zone: string) {
  return upcomingExams(courses, now, zone)[0]
}
export function scheduleLabels(exam: Schedule, zh: boolean, deviceZone: string) {
  const language = zh ? 'zh-CN' : 'en-AU'
  const zone = exam.dayOnly ? 'UTC' : exam.campus ? campusZone : deviceZone
  const part = (timeZone: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(language, { timeZone, ...options }).format(exam.instant)
  const day = String(Number(dayIn(exam.instant, zone).slice(-2)))
  const month = part(zone, { month: 'short' })
  const weekday = part(zone, { weekday: 'short' })
  const time = (z: string) => part(z, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const date = part(zone, { month: 'short', day: 'numeric', weekday: 'short' })
  const fullDate = part(zone, { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' })
  if (exam.dayOnly) return { day, month, weekday, date, fullDate, time: '', other: '' }
  const differs =
    zone !== deviceZone &&
    (time(zone) !== time(deviceZone) || dayIn(exam.instant, zone) !== dayIn(exam.instant, deviceZone))
  const localDate =
    dayIn(exam.instant, zone) !== dayIn(exam.instant, deviceZone)
      ? part(deviceZone, { month: 'short', day: 'numeric' }) + ' '
      : ''
  const local = zh ? '本地' : 'Local'
  return {
    day,
    month,
    weekday,
    date,
    fullDate,
    time: (exam.campus ? (zh ? '悉尼' : 'Sydney') : local) + ' ' + time(zone),
    other: differs ? local + ' ' + localDate + time(deviceZone) : '',
  }
}

const stamp = (date: Date) =>
  date
    .toISOString()
    .replace(/\.\d{3}Z/, 'Z')
    .replace(/[-:]/g, '')
const escape = (s: string) =>
  s
    .replaceAll('\\', '\\\\')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/[,;]/g, (c) => '\\' + c)
// Fold on UTF-8 code point boundaries so calendar clients can import bilingual titles.
function fold(line: string) {
  const encoder = new TextEncoder()
  let result = '',
    bytes = 0
  for (const char of line) {
    const size = encoder.encode(char).length
    if (bytes + size > 75) {
      result += '\r\n '
      bytes = 1
    }
    result += char
    bytes += size
  }
  return result
}
function eventLines(exam: Schedule, now: Date) {
  const { course, dayOnly, value, instant } = exam
  const label = course.code + ' · ' + courseTitle(course) + ' · Exam 考试'
  return [
    'BEGIN:VEVENT',
    'UID:exam-' + encodeURIComponent(course.id) + '-' + stamp(instant) + '@exammaster.tech',
    'DTSTAMP:' + stamp(now),
    dayOnly ? 'DTSTART;VALUE=DATE:' + value.replaceAll('-', '') : 'DTSTART:' + stamp(instant),
    'SUMMARY:' + escape(label),
    'END:VEVENT',
  ]
}
export function calendarText(selection: Schedule | Schedule[], now: Date) {
  const exams = Array.isArray(selection) ? selection : [selection]
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Exam Master//Study schedule//EN',
    'CALSCALE:GREGORIAN',
    ...exams.flatMap((exam) => eventLines(exam, now)),
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n')
}
export function downloadCalendar(exam: Schedule | Schedule[]) {
  const file = new Blob([calendarText(exam, new Date())], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = Array.isArray(exam)
    ? 'Exam-Master-exams.ics'
    : exam.course.code.replace(/[^a-z0-9-]/gi, '') + '-exam.ics'
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}
