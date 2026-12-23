'use client'
import { courseMatches } from '@/lib/course-names'
import { CourseTitle } from '@/components/CourseTitle'

import Link from 'next/link'
import Image from 'next/image'
import { useState } from 'react'
import { ArrowRight, BookOpen, ChevronRight, LibraryBig, Plus, Search, X } from 'lucide-react'
import { Blank, Button, Loading, Notice, PageHead, Tool } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { courseUrl, FEATURES } from '@/lib/navigation'
import type { Course } from '@/lib/types'
import ExamCountdown from '@/components/ExamCountdown'
import { StudyToday } from './StudyToday'
import { coverFor } from './cover'
import { useWorkspace } from './Workspace'
import { EnrollDialog } from './Enrollment'
import './catalog.css'

function CourseTile({ course, wide }: { course: Course; wide: boolean }) {
  const { lang } = useLang()
  const { guest } = useWorkspace()
  const { artwork, palette } = coverFor(course)
  return (
    <Link
      prefetch={false}
      href={courseUrl(course.id)}
      className={'course-tile panel hue-' + palette + (wide ? ' wide' : '')}
      data-art={artwork}
    >
      <div className="course-art" aria-hidden>
        <picture>
          <source media="(prefers-color-scheme: dark)" srcSet={`/course-${artwork}-dark.webp`} />
          <Image src={`/course-${artwork}.webp`} fill unoptimized alt="" />
        </picture>
        {artwork === 'vision' && (
          <svg
            className="focus-frame"
            viewBox="0 0 100 88"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
          >
            <path d="M18 2H8Q2 2 2 8V20M82 2H92Q98 2 98 8V20M2 68V80Q2 86 8 86H18M98 68V80Q98 86 92 86H82" />
            <path d="M45 44H55M50 39V49" />
          </svg>
        )}
      </div>
      <div className="tile-content">
        <span className="tile-code">{course.code}</span>
        <h2>
          <CourseTitle course={course} />
        </h2>
        {guest ? (
          <span className="fine">
            {lang === 'zh' ? 'Sobel 算子 · 3 张双语闪卡' : 'Sobel · 3 bilingual cards'}
          </span>
        ) : (
          <ExamCountdown examDate={course.exam_date} />
        )}
        <span className="tile-go">
          {guest
            ? lang === 'zh'
              ? '开始练闪卡'
              : 'Study flashcards'
            : lang === 'zh'
              ? '进入课程'
              : 'Open course'}{' '}
          <ArrowRight size={16} />
        </span>
      </div>
    </Link>
  )
}

export default function Catalog() {
  const { lang, t } = useLang()
  const { loading, guest, error, retry, mine, available, enrollment, visible } = useWorkspace()
  const status = enrollment.data
  const zh = lang === 'zh'
  const [search, setSearch] = useState('')
  const [target, setTarget] = useState<Course | null>(null)
  const term = search.trim().toLowerCase()
  const matches = (c: Course) => courseMatches(c, term)
  const joined = mine.filter(matches)
  const other = available.filter(matches)
  if (loading) return <Loading />
  if (error && !status)
    return (
      <div className="page">
        <Blank title={zh ? '课程暂时无法加载' : 'Could not load courses'} detail={error}>
          <Button onClick={retry}>{zh ? '重试' : 'Retry'}</Button>
        </Blank>
      </div>
    )
  return (
    <div className="page catalog">
      <PageHead
        title={guest ? (zh ? '示例课程' : 'Sample course') : t('my_courses')}
        detail={
          guest
            ? zh
              ? '读两页双语讲义，试着用英文解释图像边缘。'
              : 'Read a two-page lab and explain image edges in English.'
            : status &&
              [
                status.current_year + ' ' + status.current_term,
                (zh ? '已选 ' : 'Enrolled ') + status.slots_used + ' / ' + status.max_per_term,
                (zh ? '剩余名额 ' : 'Slots left ') + status.slots_remaining,
              ].join('  ·  ')
        }
      >
        <div className="catalog-actions">
          <Link className="btn library-shortcut" href="/library" prefetch={false}>
            <LibraryBig size={18} />
            {t('library')}
          </Link>
          {!guest && (
            <label className="course-search">
              <Search size={18} />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={zh ? '搜索课程' : 'Search courses'}
                placeholder={zh ? '课号或中英文名' : 'Code or name'}
              />
              {search && (
                <Tool label={zh ? '清除' : 'Clear'} onClick={() => setSearch('')}>
                  <X size={16} />
                </Tool>
              )}
            </label>
          )}
        </div>
      </PageHead>
      {error && (
        <Notice>
          {error}{' '}
          <button type="button" className="action-link" onClick={retry}>
            {zh ? '重试' : 'Retry'}
          </button>
        </Notice>
      )}
      {!guest && !term && mine.length > 0 && <StudyToday courses={mine} />}
      {joined.length > 0 && (
        <div className="enrolled-list">
          {joined.map((course) => (
            <CourseTile key={course.id} course={course} wide={joined.length === 1} />
          ))}
        </div>
      )}
      {!visible.length && !error && (
        <Blank icon={BookOpen} title={zh ? '暂时没有课程' : 'No courses available'}>
          <Button onClick={retry}>{zh ? '刷新' : 'Refresh'}</Button>
        </Blank>
      )}
      {term && joined.length + other.length === 0 && (
        <Blank icon={Search} title={zh ? '没有匹配的课程' : 'No matches'}>
          <Button onClick={() => setSearch('')}>{zh ? '清除搜索' : 'Clear search'}</Button>
        </Blank>
      )}
      {guest && joined.length > 0 && (
        <>
          <h2 className="section-title">{zh ? '选择学习方式' : 'Explore study tools'}</h2>
          <div className="study-shortcuts">
            {FEATURES.map(({ view, icon: Icon, labelKey }) => (
              <Link prefetch={false} href={courseUrl(joined[0].id, view)} key={view} className="panel">
                <span>
                  <Icon size={22} />
                </span>
                {t(labelKey)}
                <ChevronRight size={16} />
              </Link>
            ))}
          </div>
          <div className="catalog-guest spread">
            <p>
              {zh
                ? '注册后可以选择自己的课程，上传学习资料。'
                : 'Register to enroll in courses and upload materials.'}
            </p>
            <Link prefetch={false} href="/register" className="action-link">
              {zh ? '注册账号' : 'Sign up'}
              <ChevronRight size={16} />
            </Link>
          </div>
        </>
      )}
      {other.length > 0 && status && (
        <>
          <div className="spread catalogue-caption">
            <h2 className="section-title">{zh ? '可选课程' : 'Available courses'}</h2>
            <span className="fine">
              {!status.slots_remaining
                ? zh
                  ? '本学期名额已满'
                  : 'Term limit reached'
                : status.enrollment_cost + (zh ? ' 积分 / 门' : ' credits per course')}
            </span>
          </div>
          <ul className="panel available-courses">
            {other.map((course) => (
              <li key={course.id}>
                <span className="course-label">{course.code}</span>
                <div>
                  <h3>
                    <CourseTitle course={course} />
                  </h3>
                  <ExamCountdown examDate={course.exam_date} />
                </div>
                <Button
                  className="tinted small"
                  disabled={!status.slots_remaining}
                  onClick={() => setTarget(course)}
                >
                  <Plus size={15} />
                  {zh ? '选课' : 'Enroll'}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      {target && <EnrollDialog course={target} onClose={() => setTarget(null)} />}
    </div>
  )
}
