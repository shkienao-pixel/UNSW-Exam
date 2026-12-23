import { moments, shiftDay, calendarDays, validDay } from '@/design/dates'
import { describe, it, expect, vi, afterEach } from 'vitest'
import type { Course } from '@/lib/types'
import {
  calendarText,
  nextExam,
  plannedExam,
  scheduleLabels,
  scheduledExam,
  upcomingExams,
} from '@/features/workspace/calendar'
import { lastView, keepView, keepDeck, lastDeck, continueLink } from '@/features/workspace/recent'
const course = (exam_date: string, code = 'COMP9517'): Course => ({
  id: 'my-course',
  code,
  name: '计算机视觉',
  exam_date,
  created_at: '',
  updated_at: '',
})
const now = new Date('2026-01-05T00:00:00Z')
describe('study across time zones', () => {
  it('uses actual Sydney DST for known courses and local dates over the international date line', () => {
    const jan = scheduledExam(course('2026-01-07T22:00:00Z'))!
    const jul = scheduledExam(course('2026-07-07T23:00:00Z'))!
    expect(scheduleLabels(jan, true, 'Asia/Shanghai')).toMatchObject({
      day: '8',
      time: '悉尼 09:00',
      other: '本地 06:00',
    })
    expect(scheduleLabels(jul, true, 'Asia/Shanghai')).toMatchObject({
      time: '悉尼 09:00',
      other: '本地 07:00',
    })
    expect(scheduleLabels(jul, false, 'America/Los_Angeles').other).toMatch(/7 Jul.*16:00/)
    expect(scheduleLabels(jul, true, 'Australia/Sydney').other).toBe('')
    expect(scheduleLabels(scheduledExam(course(jul.value, 'OTHER'))!, false, 'Asia/Shanghai').time).toBe(
      'Local 07:00',
    )
  })
  it('only offers a planner calendar when the course and device-local exam date agree', () => {
    const slot = course('2026-12-29T09:00:00+11:00')
    const zone = 'America/Los_Angeles'
    const local = plannedExam(slot, '2026-12-28', zone)!
    expect(scheduleLabels(local, false, zone)).toMatchObject({
      time: 'Sydney 09:00',
      other: 'Local 28 Dec 14:00',
    })
    expect(calendarText(local, now)).toContain('DTSTART:20261228T220000Z')
    expect(plannedExam(slot, '2026-12-29', zone)).toBeNull()
    expect(plannedExam(course('2026-12-29'), '2026-12-29', zone)?.dayOnly).toBe(true)
    expect(plannedExam(undefined, '2026-12-28', zone)).toBeNull()
  })
  it('ignores malformed and past dates; never invents a start time for a date-only exam', () => {
    const exam = nextExam(
      [course('oops'), course('2026-01-04'), course('2026-01-05'), course('2026-01-07T01:00:00Z')],
      now,
      'Australia/Sydney',
    )!
    expect(exam.dayOnly).toBe(true)
    expect(scheduleLabels(exam, true, 'Asia/Shanghai').time).toBe('')
    const text = calendarText(exam, now)
    expect(text).toContain('DTSTART;VALUE=DATE:20260105')
    expect(text).not.toContain('DTEND')
    expect(nextExam([course('')], now, 'Australia/Sydney')).toBeUndefined()
  })
  it('keeps each identity and timestamp when multiple exams share a calendar, across different time zones', () => {
    const ml = { ...course('2026-01-08T09:00:00+11:00', 'COMP9417'), id: 'ml' }
    const group = upcomingExams(
      [course('2026-02-30'), course('2026-01-04'), course('2026-01-10'), ml, course('')],
      now,
      'America/Los_Angeles',
    )
    expect(group.map((e) => e.course.id)).toEqual(['ml', 'my-course'])
    const body = calendarText(group, now)
    expect(body.match(/BEGIN:VCALENDAR/g)).toHaveLength(1)
    expect(body.match(/UID:exam-/g)).toHaveLength(2)
    expect(body).toContain('DTSTART:20260107T220000Z')
    expect(body).toContain('DTSTART;VALUE=DATE:20260110')
    for (const event of group) {
      const entry = calendarText(event, now).split('BEGIN:VEVENT')[1].split('END:VEVENT')[0]
      expect(body).toContain(entry)
    }
  })
  it('exports UTC instants and folded UTF-8 titles as an inert iCalendar file', () => {
    const row = course('2026-07-08T09:00:00+10:00', 'OTHER')
    row.name = 'Advanced topics · 专题'.repeat(10) + '\r\nURL:example.com,;'
    const text = calendarText(scheduledExam(row)!, now)
    expect(text).toContain('DTSTART:20260707T230000Z\r\n')
    expect(text).not.toContain('\r\nURL:')
    expect(text).not.toContain('�')
    for (const line of text.split('\r\n'))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
  })
})
describe('private bookmarks', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('uses per-account course IDs and card positions only, and expires a completed deck', () => {
    const items = new Map()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => items.get(k),
      setItem: (k: string, v: string) => items.set(k, v),
      removeItem: (k: string) => items.delete(k),
    })
    const row = course('')
    keepView('a', row.id, 'quiz', 'practice')
    expect(continueLink(lastView('a', [row])!, null)).toBe('/courses/my-course?view=quiz&mode=practice')
    keepView('a', row.id, 'course-summary', 'outline')
    expect(continueLink(lastView('a', [row])!, null)).toBe(
      '/courses/my-course?view=course-summary&mode=outline',
    )
    keepView('a', row.id, 'resources', 'outline')
    expect(continueLink(lastView('a', [row])!, null)).toBe('/courses/my-course?view=resources')
    expect(lastView('b', [row])).toBeNull()
    expect(lastView('a', [])).toBeNull()
    keepDeck('a', row.id, { output: 4, index: 3, total: 6 })
    expect(lastDeck('a', row.id)?.index).toBe(3)
    expect(lastDeck('b', row.id)).toBeNull()
    keepDeck('a', row.id, { output: 4, index: 6, total: 6 })
    expect(lastDeck('a', row.id)).toBeNull()
  })
})

describe('campus calendar editing', () => {
  it('handles Sydney clock gaps, folds and regular time outside DST', () => {
    const zone = 'Australia/Sydney'
    expect(moments('2026-10-04', '02:15', zone)).toHaveLength(0)
    expect(moments('2026-04-05', '02:15', zone).map((t) => t.iso)).toEqual([
      '2026-04-04T15:15:00.000Z',
      '2026-04-04T16:15:00.000Z',
    ])
    expect(moments('2026-07-02', '09:10', zone)[0].iso).toBe('2026-07-01T23:10:00.000Z')
    expect(moments('2026-07-01', '09:45', 'Asia/Kathmandu')[0].label).toBe('UTC+05:45')
  })
  it('never rolls a malformed day over, keeps month jumps on a valid day and starts weeks on Monday', () => {
    expect(validDay('2027-02-29')).toBe(false)
    expect(shiftDay('2028-01-31', 0, 1)).toBe('2028-02-29')
    expect(shiftDay('2026-01-01', -1)).toBe('2025-12-31')
    expect(calendarDays('2026-06')[0]).toBe('2026-06-01')
    expect(calendarDays('2028-02').filter(Boolean)).toHaveLength(29)
  })
})
