'use client'
import { useEffect } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { useParams, useSearchParams } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { useDock } from '@/features/windows/Dock'
import { keepView } from '@/features/workspace/recent'
import { useAuth } from '@/lib/auth-context'
import { validWeek } from '@/lib/studyWeek'
import { courseUrl, courseView } from '@/lib/navigation'
import { useWorkspace } from '@/features/workspace/Workspace'
import { LockedCourse } from '@/features/workspace/Enrollment'
import { Blank, Button, Loading } from '@/design/ui'

const loading = () => <Loading />
const Flashcards = dynamic(() => import('@/features/flashcards/Flashcards'), { loading })
const Exams = dynamic(() => import('@/features/exams/Exams'), { loading })
const Mistakes = dynamic(() => import('@/features/mistakes/Mistakes'), { loading })
const Planner = dynamic(() => import('@/features/planner/Planner'), { loading })
const Summary = dynamic(() => import('@/features/knowledge/Knowledge'), { loading })
const Classroom = dynamic(() => import('@/features/classroom/Classroom'), { loading })
const SampleLibrary = dynamic(() => import('@/features/sample/SampleLibrary').then((m) => m.SampleLibrary), {
  loading,
})
const SamplePlan = dynamic(() => import('@/features/sample/SamplePlan'), { loading })
const Resources = dynamic(() => import('@/features/resources/Library'), { loading })

export default function CourseScreen() {
  const { id } = useParams<{ id: string }>()
  const params = useSearchParams()
  const view = courseView(params.get('view'))
  const mode = params.get('view') === 'outline' ? 'outline' : params.get('mode')
  const { user } = useAuth()
  const { guest, visible, mine, loading: pending, error, retry } = useWorkspace()
  const course = visible.find((c) => c.id === id)
  const enrolled = mine.some((c) => c.id === id)
  const { setCourseContext } = useDock().ask
  const { lang, t } = useLang()
  const zh = lang === 'zh'
  useEffect(() => {
    if (course && enrolled) setCourseContext(id)
  }, [id, course, enrolled, setCourseContext])
  useEffect(() => {
    if (!guest && user && enrolled && !error && !pending) keepView(user.id, id, view, mode)
  }, [guest, user, enrolled, error, pending, id, view, mode])
  if (pending) return <Loading />
  if (error)
    return (
      <div className="page">
        <Blank title={zh ? '无法确认课程信息' : 'Could not check access'} detail={error}>
          <Button onClick={retry}>{zh ? '重试' : 'Retry'}</Button>
        </Blank>
      </div>
    )
  if (!course)
    return (
      <div className="page">
        <Blank title={t('course_404')}>
          <Link href="/dashboard" className="btn primary">
            {t('all_courses')}
          </Link>
        </Blank>
      </div>
    )
  if (!enrolled) return <LockedCourse course={course} />
  const from = params.get('from')
  const week = validWeek(params.get('week'))
  const returnTo =
    from === 'planner'
      ? { href: courseUrl(id, 'planner'), label: zh ? '返回复习计划' : 'Back to study plan' }
      : from === 'library'
        ? { href: '/library', label: zh ? '返回资料库' : 'Back to library' }
        : from === 'resources' && view !== 'resources'
          ? {
              href: courseUrl(id, 'resources') + (week ? '&week=' + week : ''),
              label: zh ? '返回课程资料' : 'Back to course files',
            }
          : null
  const sample = guest ? course : null
  function content() {
    switch (view) {
      case 'flashcards':
        return <Flashcards courseId={id} />
      case 'quiz':
        return <Exams courseId={id} />
      case 'planner':
        return sample ? <SamplePlan course={sample} /> : <Planner courseId={id} />
      case 'course-summary':
        return <Summary courseId={id} />
      case 'notes-and-mistakes':
        return <Mistakes courseId={id} />
      case 'classroom':
        return <Classroom courseId={id} />
      case 'resources':
        return sample ? <SampleLibrary course={sample} /> : <Resources courseId={id} />
    }
  }
  return (
    <div key={id + view} className={'page course-view ' + (view === 'planner' ? 'narrow' : '')}>
      {returnTo &&
        !guest &&
        (view === 'resources' || view === 'flashcards' || (view === 'quiz' && mode === 'practice')) && (
          <Link prefetch={false} className="action-link study-return" href={returnTo.href}>
            <ChevronLeft size={17} /> {returnTo.label}
          </Link>
        )}
      {content()}
    </div>
  )
}
