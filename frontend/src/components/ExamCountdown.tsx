'use client'
import { useState, useEffect } from 'react'
import { CalendarClock } from 'lucide-react'
import { useLang } from '@/lib/i18n'

export function remainingTime(exam: string, now: number) {
  const diff = new Date(exam).getTime() - now
  if (!Number.isFinite(diff)) return null
  const seconds = Math.max(0, Math.floor(diff / 1000))
  const two = (num: number) => String(num).padStart(2, '0')
  return {
    ended: diff <= 0,
    days: Math.floor(seconds / 86400),
    clock: [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60].map(two).join(':'),
  }
}
export default function ExamCountdown({ examDate }: { examDate?: string | null }) {
  const { lang } = useLang()
  const [now, setNow] = useState(Date.now)
  const left = examDate ? remainingTime(examDate, now) : null
  const interval = left && !left.ended ? (left.days < 14 ? 1000 : 60_000) : 0
  useEffect(() => {
    if (!interval) return
    const timer = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(timer)
  }, [interval])
  if (!left || !examDate) return null
  const label = left.ended
    ? lang === 'zh'
      ? '考试已结束'
      : 'Exam finished'
    : (lang === 'zh' ? '距考试 ' + left.days + ' 天' : 'Exam in ' + left.days + 'd') +
      (left.days < 14 ? ' ' + left.clock : '')
  return (
    <time
      className="exam-clock"
      dateTime={examDate}
      title={new Date(examDate).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-AU')}
    >
      <CalendarClock size={15} />
      {label}
    </time>
  )
}
