'use client'
import { useState, useEffect } from 'react'
import Link from 'next/link'
import { ArrowUpRight, CircleCheck, LibraryBig, Lock, RefreshCw, Search, X } from 'lucide-react'
import { useWorkspace } from '@/features/workspace/Workspace'
import { CourseTitle } from '@/components/CourseTitle'
import { Blank, Button, Loading, Notice, PageHead, Tool } from '@/design/ui'
import { Picker } from '@/design/Picker'
import { useLang } from '@/lib/i18n'
import { useAuth } from '@/lib/auth-context'
import { courseUrl } from '@/lib/navigation'
import { courseTitle } from '@/lib/course-names'
import { artifacts } from '@/lib/http/courses'
import { useResource } from '@/hooks/useResource'
import type { Artifact, Course, DocType } from '@/lib/types'
import { FileDialog, type FileAction } from './FileDialog'
import { WeekPicker } from './WeekPicker'
import { FileRow } from './Library'
import { categories, categoryName } from './files'
import { teachingWeek } from '@/lib/studyWeek'
import { readSearch, saveSearch, searchCollection } from './search'
import './hub.css'

type Shelf = { course: Course; files: Artifact[]; unavailable: boolean }
async function shelves(mine: Course[]): Promise<Shelf[]> {
  return Promise.all(
    mine.map(async (course) => {
      try {
        const rows = await artifacts.list(course.id)
        return {
          course,
          files: rows.filter((row) => row.course_id === course.id && row.status === 'approved'),
          unavailable: false,
        }
      } catch {
        return { course, files: [], unavailable: true }
      }
    }),
  )
}

export function LibraryHub() {
  const { mine, guest, loading, error, retry } = useWorkspace()
  const { user } = useAuth()
  const zh = useLang().lang === 'zh'
  const key =
    !user || guest || loading || !mine.length || error
      ? null
      : JSON.stringify([user.id, ...mine.map((c) => c.id)])
  const collection = useResource(key, () => shelves(mine))
  if (loading) return <Loading />
  if (guest)
    return (
      <Blank
        icon={Lock}
        title={zh ? '登录后查看课程资料库' : 'Sign in to access the library'}
        detail={
          zh
            ? '注册并选课后，可以查找讲义、实验材料和往年真题。'
            : 'Enroll to see lectures, labs and past papers.'
        }
      >
        <Link href="/register" className="btn primary">
          {zh ? '注册账号' : 'Sign up'}
        </Link>
      </Blank>
    )
  if (error || collection.error)
    return (
      <Blank title={zh ? '无法加载资料库' : 'Library unavailable'} detail={error || collection.error}>
        <Button onClick={error ? retry : collection.refresh}>{zh ? '重试' : 'Retry'}</Button>
      </Blank>
    )
  if (!mine.length)
    return (
      <Blank
        icon={LibraryBig}
        title={zh ? '选课后，课程文件会汇集在这里' : 'Enroll in a course to see its files here'}
      >
        <Link href="/dashboard" className="btn primary">
          {zh ? '去选课' : 'Browse courses'}
        </Link>
      </Blank>
    )
  if (!collection.data) return <Loading />
  return (
    <Collection
      key={key}
      storageKey={'exam:library:v1:' + key}
      data={collection.data}
      busy={collection.loading}
      reload={collection.refresh}
      update={(file) =>
        collection.mutate((rows) =>
          rows.map((row) =>
            row.course.id === file.course_id
              ? { ...row, files: row.files.map((f) => (f.id === file.id ? file : f)) }
              : row,
          ),
        )
      }
    />
  )
}

function Collection({
  storageKey,
  data,
  busy,
  reload,
  update,
}: {
  storageKey: string
  data: Shelf[]
  busy: boolean
  reload: () => void
  update: (file: Artifact) => void
}) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const [prior] = useState(() => readSearch(storageKey))
  const [query, search] = useState(prior.query)
  const [week, choose] = useState(prior.week)
  const [category, filter] = useState<DocType | 'all'>(prior.category)
  const [access, scope] = useState<'all' | 'ready' | 'locked'>(prior.access)
  useEffect(
    () => saveSearch(storageKey, { query, week, category, access }),
    [storageKey, query, week, category, access],
  )
  const handoffWeek = week || teachingWeek(query).week
  const courseFiles = (id: string) =>
    courseUrl(id, 'resources') + '&from=library' + (handoffWeek ? '&week=' + handoffWeek : '')
  const [action, open] = useState<Exclude<FileAction, { type: 'all' }> | null>(null)
  const [lastUnlock, remember] = useState<Pick<Artifact, 'course_id' | 'id'>>()
  const folder =
    access === 'locked' && lastUnlock ? data.find((row) => row.course.id === lastUnlock.course_id) : undefined
  const unlocked = folder?.files.find((f) => f.id === lastUnlock?.id && f.is_locked === false)
  const receipt =
    folder &&
    unlocked &&
    searchCollection([unlocked], folder.course, { query, week, category, access: 'ready' }).length
      ? unlocked
      : null
  const files = data.flatMap((row) => row.files)
  const failed = data.filter((row) => row.unavailable)
  const shown = data
    .map((row) => ({
      course: row.course,
      files: searchCollection(row.files, row.course, { query, week, category, access }),
    }))
    .filter((row) => row.files.length)
  const count = shown.reduce((total, row) => total + row.files.length, 0)
  const hasFilters = !!(query || week || category !== 'all' || access !== 'all')
  const folders = (
    <div className="shelves">
      {data.map(({ course, files, unavailable }) => (
        <Link key={course.id} href={courseFiles(course.id)} className="shelf panel" prefetch={false}>
          <span className="shelf-art" aria-hidden>
            <i />
            <i />
            <i />
          </span>
          <span className="shelf-copy">
            <strong>{course.code}</strong>
            <CourseTitle course={course} />
            <small>
              {unavailable
                ? zh
                  ? '暂未加载'
                  : 'Unavailable'
                : zh
                  ? files.length + ' 份资料 · 上传与分组'
                  : files.length + ' files · Upload & organize'}
            </small>
          </span>
          <ArrowUpRight size={17} aria-hidden />
        </Link>
      ))}
    </div>
  )
  function clear() {
    search('')
    choose(0)
    filter('all')
    scope('all')
  }
  return (
    <>
      <PageHead
        title={zh ? '资料库' : 'Library'}
        detail={zh ? 'Library · 已选课程的讲义、习题和历年真题' : 'Lectures, labs and past papers.'}
      >
        <Tool label={zh ? '刷新资料库' : 'Refresh library'} onClick={reload} disabled={busy}>
          <RefreshCw size={18} className={busy ? 'animate-spin' : ''} />
        </Tool>
      </PageHead>
      <div className="hub">
        {failed.length > 0 && (
          <Notice tone="warning">
            {failed.map((row) => row.course.code).join(', ')}
            {zh ? ' 未能载入，其余课程仍可查看。' : ' could not load. Other courses are available.'}{' '}
            <button type="button" className="action-link" onClick={reload} disabled={busy}>
              {zh ? '重试' : 'Retry'}
            </button>
          </Notice>
        )}
        <div className="hub-controls">
          <label className="course-search">
            <Search size={17} />
            <input
              type="search"
              aria-label={zh ? '搜索资料' : 'Search library'}
              placeholder={zh ? '搜课程、周次或文件名' : 'Course, week or file name'}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {query && (
              <Tool label={zh ? '清空搜索' : 'Clear search'} onClick={() => search('')}>
                <X size={15} />
              </Tool>
            )}
          </label>
          <WeekPicker files={files} week={week} choose={choose} />
          <Picker<'all' | 'ready' | 'locked'>
            label={zh ? '访问权限' : 'Availability'}
            value={access}
            onChange={scope}
            options={[
              { value: 'all', label: zh ? '全部权限' : 'All files' },
              { value: 'ready', label: zh ? '可直接查看' : 'Available now' },
              { value: 'locked', label: zh ? '待解锁' : 'Locked' },
            ]}
          />
        </div>
        <div
          className="file-types no-scrollbar hub-types"
          role="group"
          aria-label={zh ? '资料类型' : 'File types'}
        >
          {(['all', ...categories] as const).map((type) => (
            <button type="button" key={type} aria-pressed={category === type} onClick={() => filter(type)}>
              {type === 'all' ? (zh ? '全部' : 'All') : categoryName(type, lang)}
            </button>
          ))}
        </div>
        {!hasFilters && folders}
        <div className="spread hub-status">
          <span className="fine" role="status">
            {access === 'locked'
              ? zh
                ? count + ' 份待解锁'
                : count + (count === 1 ? ' locked file' : ' locked files')
              : zh
                ? '共 ' + count + ' 份资料'
                : count + (count === 1 ? ' file' : ' files')}
          </span>
          {hasFilters && (
            <button type="button" className="action-link" onClick={clear}>
              {zh ? '清除筛选' : 'Clear filters'}
            </button>
          )}
        </div>
        {receipt && (
          <div className="panel unlock-receipt">
            <CircleCheck aria-hidden size={20} />
            <span role="status">
              {zh ? '已解锁' : 'Unlocked'} · {receipt.file_name}
            </span>
            <Button className="small tinted" onClick={() => open({ type: 'preview', file: receipt })}>
              {zh ? '重新打开' : 'Reopen'}
            </Button>
          </div>
        )}
        {shown.map(({ course, files: matches }) => (
          <section key={course.id} className="hub-section">
            <h2>
              <Link href={courseFiles(course.id)} prefetch={false}>
                <strong>{course.code}</strong>
                <span>{courseTitle(course)}</span>
                <ArrowUpRight size={15} aria-hidden />
              </Link>
            </h2>
            <ul className="panel library-list">
              {matches.map((file) => (
                <FileRow
                  key={file.id}
                  file={file}
                  open={(next) => {
                    if (next.type !== 'all') open(next)
                  }}
                />
              ))}
            </ul>
          </section>
        ))}
        {!count && !receipt && failed.length < data.length && (
          <Blank
            icon={Search}
            title={
              hasFilters
                ? zh
                  ? '没有匹配的资料'
                  : 'No matching files'
                : zh
                  ? '暂无公开给本课同学的资料'
                  : 'No shared materials yet'
            }
            detail={
              zh
                ? '打开课程文件夹，可以查看个人上传和审核进度。'
                : 'Open a folder to see your uploads and review status.'
            }
          />
        )}
        {hasFilters && folders}
      </div>
      {action && (
        <FileDialog
          key={action.type}
          action={action}
          courseId={action.file.course_id}
          onUnlocked={(file) => {
            remember({ course_id: file.course_id, id: file.id })
            open({ type: 'preview', file })
          }}
          onClose={() => open(null)}
          onChange={update}
          reload={reload}
        />
      )}
    </>
  )
}
