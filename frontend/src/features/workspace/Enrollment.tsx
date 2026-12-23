'use client'
import { courseTitle } from '@/lib/course-names'
import { CourseTitle } from '@/components/CourseTitle'
import Link from 'next/link'
import { useState } from 'react'
import { Lock } from 'lucide-react'
import { Dialog, Blank, Button, Notice } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { errorMessage } from '@/lib/http/client'
import type { Course } from '@/lib/types'
import { useWorkspace } from './Workspace'

export function EnrollDialog({ course, onClose }: { course: Course; onClose: () => void }) {
  const { enrollment, balance, enroll } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const zh = useLang().lang === 'zh'
  const status = enrollment.data
  if (!status) return null
  const cost = status.enrollment_cost
  const insufficient = balance !== null && balance < cost
  async function confirm() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await enroll(course)
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog title={zh ? '确认选课' : 'Confirm enrollment'} onClose={onClose} busy={busy}>
      <div>
        <strong>{course.code}</strong>
        <p className="muted">
          <CourseTitle course={course} />
        </p>
      </div>
      <div className="spread">
        <span>{zh ? '所需积分' : 'Cost'}</span>
        <strong>
          {cost} {zh ? '积分' : 'credits'}
        </strong>
      </div>
      <p className="fine">
        {zh ? '仅当前学期有效' : 'Valid for this term only'} · {status.current_year} {status.current_term} ·{' '}
        {zh ? '剩余名额' : 'Available slots'} {status.slots_remaining}
      </p>
      {insufficient && (
        <Notice tone="warning">
          {zh ? '积分不足，当前余额为 ' : 'Current balance is insufficient. Available '}
          {balance}
        </Notice>
      )}
      <Notice>{error}</Notice>
      <div className="sheet-actions">
        <Button onClick={onClose} disabled={busy}>
          {zh ? '取消' : 'Cancel'}
        </Button>
        {insufficient ? (
          <Link className="btn primary" prefetch={false} href="/credits">
            {zh ? '前往充值' : 'Buy credits'}
          </Link>
        ) : (
          <Button className="primary" onClick={confirm} busy={busy} disabled={!status.slots_remaining}>
            {zh ? '确认选课' : 'Enroll'}
          </Button>
        )}
      </div>
    </Dialog>
  )
}

export function LockedCourse({ course }: { course: Course }) {
  const { enrollment } = useWorkspace()
  const [open, setOpen] = useState(false)
  const { lang } = useLang()
  const zh = lang === 'zh'
  const available = !!enrollment.data?.slots_remaining
  return (
    <div className="page narrow">
      <Blank
        icon={Lock}
        title={course.code + ' · ' + courseTitle(course)}
        detail={
          available
            ? zh
              ? '选课后可查看本学期的学习内容。'
              : 'Enroll to access this term’s learning materials.'
            : zh
              ? '本学期选课名额已用完。'
              : 'No enrollment slots left this term.'
        }
      >
        {available && (
          <Button onClick={() => setOpen(true)} className="primary">
            {zh ? '选课' : 'Enroll'} · {enrollment.data?.enrollment_cost} {zh ? '积分' : 'credits'}
          </Button>
        )}
        <Link href="/dashboard" className="action-link">
          {zh ? '所有课程' : 'All courses'}
        </Link>
        {open && <EnrollDialog course={course} onClose={() => setOpen(false)} />}
      </Blank>
    </div>
  )
}
