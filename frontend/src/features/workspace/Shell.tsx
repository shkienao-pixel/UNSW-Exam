'use client'
import { courseOption, courseTitle } from '@/lib/course-names'
import { CourseTitle } from '@/components/CourseTitle'

import { useRef, useState, useEffect, type ReactNode } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import dynamic from 'next/dynamic'
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
  ArrowLeft,
  BookMarked,
  ChevronRight,
  CreditCard,
  LayoutGrid,
  LibraryBig,
  LogOut,
  Menu,
  MessageCircle,
  NotebookPen,
  PanelLeft,
  RefreshCw,
  Sparkles,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { useLang } from '@/lib/i18n'
import { useDock } from '@/features/windows/Dock'
import { FEATURES, courseUrl, courseView } from '@/lib/navigation'
import { Picker } from '@/design/Picker'
import { continueLink, studyPlace } from './recent'
import { LanguageButton, Tool } from '@/design/ui'
import ExamMasterLogo from '@/components/ExamMasterLogo'
import ExamCountdown from '@/components/ExamCountdown'
import { Progress } from '@/features/jobs/Progress'
import { useWorkspace } from './Workspace'
import { Feedback } from './Feedback'
import { coverFor } from './cover'

const Ask = dynamic(() => import('@/features/ask/Assistant'), { ssr: false })
const Notes = dynamic(() => import('@/features/notes/Notebook'), { ssr: false })

function Item({
  icon: Icon,
  label,
  href,
  current,
  onClick,
}: {
  icon: LucideIcon
  label: string
  href: string
  current?: boolean
  onClick: () => void
}) {
  return (
    <Link
      prefetch={false}
      className="nav-item"
      aria-label={label}
      title={label}
      aria-current={current ? 'page' : undefined}
      onClick={onClick}
      href={href}
    >
      <Icon size={19} />
      <span>{label}</span>
    </Link>
  )
}

function Navigation({ close, feedback }: { close: () => void; feedback: () => void }) {
  const { user, logout } = useAuth()
  const { guest, visible, mine, balance, wallet } = useWorkspace()
  const { lang, t } = useLang()
  const zh = lang === 'zh'
  const pathname = usePathname()
  const { id } = useParams<{ id?: string }>()
  const course = visible.find((c) => c.id === id)
  const params = useSearchParams()
  const view = courseView(params.get('view'))
  const router = useRouter()
  const identity = course && (
    <>
      <strong>{course.code}</strong>
      <CourseTitle course={course} />
    </>
  )
  return (
    <>
      <div className="nav-brand">
        <Link prefetch={false} href="/dashboard" onClick={close}>
          <ExamMasterLogo height={31} />
        </Link>
        <Tool className="drawer-only" label={zh ? '关闭菜单' : 'Close menu'} onClick={close}>
          <X size={20} />
        </Tool>
      </div>
      <nav className="nav-body no-scrollbar" aria-label={zh ? '学习导航' : 'Study'}>
        {id ? (
          <>
            <Item icon={ArrowLeft} href="/dashboard" label={t('all_courses')} onClick={close} />
            {course &&
              (mine.length > 1 && mine.some((c) => c.id === id) ? (
                <Picker
                  className="nav-course switch-course"
                  trigger={identity}
                  wide
                  label={zh ? '切换课程' : 'Switch course'}
                  value={course.id}
                  options={mine.map((c) => ({
                    ...courseOption(c),
                    icon: (
                      <Image
                        src={'/' + coverFor(c).file + '.svg'}
                        alt=""
                        width={29}
                        height={26}
                        unoptimized
                      />
                    ),
                  }))}
                  onChange={(next) => {
                    const mode = params.get('view') === 'outline' ? 'outline' : params.get('mode')
                    close()
                    router.push(continueLink(studyPlace(next, view, mode), null))
                  }}
                />
              ) : (
                <div className="nav-course">{identity}</div>
              ))}
            {FEATURES.map((f) => (
              <Item
                key={f.view}
                icon={f.icon}
                label={t(f.labelKey)}
                href={courseUrl(id, f.view)}
                current={view === f.view}
                onClick={close}
              />
            ))}
            {!guest && (
              <div className="nav-library">
                <Item
                  icon={LibraryBig}
                  href="/library"
                  label={zh ? '全部课程资料库' : 'All course materials'}
                  onClick={close}
                />
              </div>
            )}
          </>
        ) : (
          <>
            <Item
              icon={LayoutGrid}
              href="/dashboard"
              label={t('dashboard')}
              onClick={close}
              current={pathname === '/dashboard'}
            />
            <Item
              icon={LibraryBig}
              href="/library"
              label={t('library')}
              onClick={close}
              current={pathname === '/library'}
            />
            <Item
              icon={BookMarked}
              href="/mistakes"
              label={zh ? '全部错题' : 'All mistakes'}
              onClick={close}
              current={pathname === '/mistakes'}
            />
            {mine.length > 0 && (
              <>
                <p className="nav-caption">{guest ? (zh ? '示例课程' : 'Sample course') : t('my_courses')}</p>
                {mine.map((c) => (
                  <Link
                    prefetch={false}
                    className="nav-item course-shortcut"
                    key={c.id}
                    href={courseUrl(c.id)}
                    onClick={close}
                    aria-label={c.code}
                    title={c.code + ' · ' + courseTitle(c)}
                  >
                    <Image src={'/' + coverFor(c).file + '.svg'} alt="" width={26} height={22} unoptimized />
                    <span className="course-link-name">
                      {c.code}
                      <CourseTitle course={c} />
                    </span>
                    <small aria-hidden>{c.code.slice(-4)}</small>
                  </Link>
                ))}
              </>
            )}
          </>
        )}
      </nav>
      <div className="nav-tail">
        {!guest && (
          <div className="nav-wallet">
            <Link
              prefetch={false}
              href="/credits"
              onClick={close}
              className="nav-item"
              title={zh ? '积分中心' : 'Credits'}
              aria-current={pathname === '/credits' ? 'page' : undefined}
            >
              <CreditCard size={18} />
              <span>{zh ? '积分' : 'Credits'}</span>
              <b className={balance !== null && balance < 100 ? 'low' : ''}>
                {balance?.toLocaleString() ?? '—'}
              </b>
            </Link>
            <Tool
              label={zh ? '刷新积分' : 'Refresh credits'}
              onClick={wallet.refresh}
              disabled={wallet.loading}
            >
              <RefreshCw size={15} className={wallet.loading ? 'animate-spin' : ''} />
            </Tool>
          </div>
        )}
        <button
          className="nav-item"
          onClick={() => {
            close()
            feedback()
          }}
          aria-label={zh ? '问题反馈' : 'Feedback'}
          title={zh ? '问题反馈' : 'Feedback'}
        >
          <MessageCircle size={18} />
          <span>{zh ? '问题反馈' : 'Feedback'}</span>
        </button>
        <div className="nav-person">
          <span className="person-avatar">{guest ? 'G' : user?.email[0].toUpperCase()}</span>
          <div>
            {guest ? (
              <Link prefetch={false} href="/register" onClick={close}>
                {zh ? '访客 · 注册账号' : 'Guest · Sign up'}
              </Link>
            ) : (
              <span title={user?.email}>{user?.email}</span>
            )}
          </div>
          <Tool label={t('logout')} onClick={logout}>
            <LogOut size={17} />
          </Tool>
        </div>
      </div>
    </>
  )
}

function StudyTools({ courseId, resolving }: { courseId?: string; resolving: boolean }) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const { ask, note, openNotes } = useDock()
  const hint = resolving ? (zh ? '正在确认课程权限' : 'Checking course access') : undefined
  return (
    <div className="study-tools">
      <LanguageButton />
      <Tool
        label={zh ? '笔记' : 'Notes'}
        disabled={resolving}
        title={hint ?? (zh ? '笔记' : 'Notes')}
        aria-pressed={!!note}
        onClick={() => openNotes(courseId)}
      >
        <NotebookPen size={19} />
      </Tool>
      <button
        className="btn small tinted ai-tool"
        aria-label={zh ? 'AI 问答' : 'AI Q&A'}
        disabled={resolving}
        title={hint}
        onClick={() => ask.showAsk()}
      >
        <Sparkles size={16} />
        <span>{zh ? 'AI 问答' : 'AI Q&A'}</span>
        {ask.unread > 0 && <b>{ask.unread}</b>}
      </button>
      {ask.started && <Ask />}
      {!!note && <Notes />}
    </div>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  const { lang, t } = useLang()
  const zh = lang === 'zh'
  const { id } = useParams<{ id?: string }>()
  const { guest, visible, mine, loading, error } = useWorkspace()
  const current = visible.find((c) => c.id === id)
  const [compact, setCompact] = useState<boolean>()
  const [feedback, setFeedback] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const main = useRef<HTMLElement>(null)
  const path = usePathname()
  const view = courseView(useSearchParams().get('view'))
  const active = FEATURES.find((f) => f.view === view)
  const label =
    path === '/library'
      ? t('library')
      : path.startsWith('/classroom/')
        ? t('classroom')
        : id && active
          ? t(active.labelKey)
          : path === '/credits'
            ? zh
              ? '积分中心'
              : 'Credits'
            : path === '/mistakes'
              ? t('mistakes')
              : t('dashboard')
  const close = () => drawer.current?.close()
  useEffect(() => {
    const media = matchMedia('(min-width: 761px)')
    const hide = () => {
      if (media.matches) drawer.current?.close()
    }
    media.addEventListener('change', hide)
    return () => media.removeEventListener('change', hide)
  }, [])
  useEffect(() => {
    main.current?.scrollTo(0, 0)
    drawer.current?.close()
    document.title = [current?.code, label, 'Exam Master'].filter(Boolean).join(' · ')
  }, [path, view, current?.code, label])
  const nav = <Navigation close={close} feedback={() => setFeedback(true)} />
  return (
    <div className="study-shell" data-compact={compact}>
      <a href="#study-main" className="skip-link">
        {zh ? '跳到内容' : 'Skip to content'}
      </a>
      <aside className="nav-rail">{nav}</aside>
      <dialog
        className="drawer"
        aria-label={zh ? '菜单' : 'Menu'}
        ref={drawer}
        onClick={(e) => {
          if (e.target === drawer.current && e.clientX > e.currentTarget.getBoundingClientRect().right)
            close()
        }}
      >
        {nav}
      </dialog>
      <div className="study-area">
        <header className="study-bar">
          <div className="study-path">
            <Tool
              className="rail-only"
              label={zh ? '切换侧栏' : 'Toggle sidebar'}
              onClick={() => setCompact((c) => !(c ?? matchMedia('(max-width:1020px)').matches))}
            >
              <PanelLeft size={19} />
            </Tool>
            <Tool
              className="drawer-only"
              label={zh ? '打开菜单' : 'Open menu'}
              onClick={() => drawer.current?.showModal()}
            >
              <Menu size={20} />
            </Tool>
            {current ? (
              <>
                <Link prefetch={false} href="/dashboard">
                  {current.code}
                  <span className="mobile-course">
                    <CourseTitle course={current} />
                  </span>
                </Link>
                <ChevronRight size={14} />
              </>
            ) : null}
            <span>{label}</span>
          </div>
          {!guest && <ExamCountdown examDate={current?.exam_date} />}
          <StudyTools
            courseId={mine.find((c) => c.id === id)?.id}
            resolving={path.startsWith('/courses/') && (loading || !!error)}
          />
        </header>
        <main id="study-main" tabIndex={-1} ref={main}>
          {children}
        </main>
      </div>
      {feedback && <Feedback onClose={() => setFeedback(false)} />}
      <Progress />
    </div>
  )
}
