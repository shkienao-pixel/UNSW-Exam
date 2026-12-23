'use client'
import { Picker } from '@/design/Picker'
import { useEffect, useState, type ComponentType } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import {
  BookOpen,
  ChevronDown,
  Files,
  KeyRound,
  LogOut,
  MessageSquare,
  ReceiptText,
  ShieldCheck,
  Ticket,
  Users,
  Library,
} from 'lucide-react'
import { Button, Confirm, LanguageButton, Loading, Notice } from '@/design/ui'
import ExamMasterLogo from '@/components/ExamMasterLogo'
import { useLang } from '@/lib/i18n'
import { ApiError, errorMessage } from '@/lib/http/client'
import { createAdminClient, type AdminClient, type Course } from './api'
import { AdminContext } from './shared'
import './admin.css'

const loading = () => <Loading />
const tabs = [
  {
    id: 'courses',
    title: ['课程管理', 'Courses'],
    icon: Library,
    View: dynamic(() => import('./Courses'), { loading }),
  },
  {
    id: 'files',
    title: ['资料审核', 'Materials'],
    icon: Files,
    View: dynamic(() => import('./Materials'), { loading }),
  },
  {
    id: 'publishing',
    title: ['课程内容', 'Publishing'],
    icon: BookOpen,
    View: dynamic(() => import('./Publishing'), { loading }),
  },
  {
    id: 'users',
    title: ['用户管理', 'Users'],
    icon: Users,
    View: dynamic(() => import('./Users'), { loading }),
  },
  {
    id: 'invites',
    title: ['邀请码', 'Invites'],
    icon: Ticket,
    View: dynamic(() => import('./Invites'), { loading }),
  },
  {
    id: 'feedback',
    title: ['用户反馈', 'Feedback'],
    icon: MessageSquare,
    View: dynamic(() => import('./Feedback'), { loading }),
  },
  {
    id: 'orders',
    title: ['充值订单', 'Orders'],
    icon: ReceiptText,
    View: dynamic(() => import('./Orders'), { loading }),
  },
  {
    id: 'keys',
    title: ['API 密钥', 'API keys'],
    icon: KeyRound,
    View: dynamic(() => import('./Keys'), { loading }),
  },
] as const

type Session = { client: AdminClient; courses: Course[] }
function Gate({ accept }: { accept: (session: Session) => void }) {
  const zh = useLang().lang === 'zh'
  const [input, set] = useState('')
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  async function login() {
    if (!input.trim() || busy) return
    wait(true)
    report('')
    try {
      const client = createAdminClient(input.trim())
      const courses = await client.courses()
      set('')
      accept({ client, courses })
    } catch (e) {
      report(
        e instanceof ApiError && [401, 403].includes(e.status)
          ? zh
            ? '管理密钥无效。'
            : 'Invalid admin secret.'
          : errorMessage(e),
      )
    } finally {
      wait(false)
    }
  }
  return (
    <main className="admin-gate">
      <form
        className="panel inset stack"
        onSubmit={(e) => {
          e.preventDefault()
          void login()
        }}
      >
        <div className="spread">
          <Link prefetch={false} href="/">
            <ExamMasterLogo height={30} />
          </Link>
          <LanguageButton />
        </div>
        <div className="admin-emblem">
          <ShieldCheck size={28} />
        </div>
        <h1>{zh ? '管理控制台' : 'Admin console'}</h1>
        <label className="field">
          {zh ? '管理密钥' : 'Admin secret'}
          <input
            type="password"
            className="control"
            autoComplete="off"
            value={input}
            disabled={busy}
            onChange={(e) => set(e.target.value)}
            required
          />
        </label>
        <Notice>{error}</Notice>
        <Button type="submit" busy={busy} disabled={!input.trim()} className="primary large">
          {zh ? '验证并进入' : 'Sign in'}
        </Button>
      </form>
    </main>
  )
}

function Workspace({ session, exit }: { session: Session; exit: () => void }) {
  const zh = useLang().lang === 'zh'
  const [courses, setCourses] = useState(session.courses)
  const [toast, message] = useState('')
  const [dirty, setDirty] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [leaving, leave] = useState(false)
  const [active, select] = useState(0)
  const [visited, visit] = useState(new Set<number>())
  function switchTab(i: number) {
    select(i)
    visit((prev) => new Set(prev).add(i))
    message('')
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => message(''), 5000)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    if (!dirty && !uploading) return
    function unload(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [dirty, uploading])
  const label = tabs[active].title[zh ? 0 : 1]
  return (
    <AdminContext.Provider
      value={{ client: session.client, courses, setCourses, message, setDirty, setUploading }}
    >
      <div className="admin-shell">
        <header className="admin-bar">
          <Link prefetch={false} href="/" target="_blank" rel="noopener noreferrer">
            <ExamMasterLogo height={29} />
          </Link>
          <span className="fine">{zh ? '管理控制台' : 'Admin console'}</span>
          <div className="cluster">
            <LanguageButton />
            <Button className="small" disabled={uploading} onClick={() => (dirty ? leave(true) : exit())}>
              <LogOut size={15} />
              {zh ? '退出管理' : 'Sign out'}
            </Button>
          </div>
        </header>
        <div className="admin-main">
          <nav className="admin-nav" aria-label={zh ? '管理模块' : 'Admin sections'}>
            {tabs.map(({ icon: Icon, id, title }, i) => (
              <button
                key={id}
                type="button"
                aria-current={active === i ? 'page' : undefined}
                onClick={() => switchTab(i)}
              >
                <Icon size={17} />
                {title[zh ? 0 : 1]}
              </button>
            ))}
          </nav>
          <main className="stack">
            <div className="admin-heading">
              <h1>{label}</h1>
              <ChevronDown size={22} aria-hidden />{' '}
              <Picker<number>
                label={zh ? '管理模块' : 'Admin sections'}
                value={active}
                onChange={switchTab}
                options={tabs.map(({ title, icon: Icon }, i) => ({
                  value: i,
                  label: title[zh ? 0 : 1],
                  icon: <Icon size={18} />,
                }))}
              />
            </div>
            {toast && <Notice tone="success">{toast}</Notice>}
            {tabs.map(({ id, View }, i) => {
              // Keep an upload queue or unsaved publication editor alive while navigating.
              if (i !== active && (!visited.has(i) || !['files', 'publishing'].includes(id))) return null
              const Screen: ComponentType = View
              return (
                <div key={id} hidden={i !== active}>
                  <Screen />
                </div>
              )
            })}
          </main>
        </div>
      </div>
      {leaving && (
        <Confirm
          title={zh ? '放弃修改并退出？' : 'Discard edits and sign out?'}
          detail={
            zh ? '课程内容还有未保存的修改。退出后无法恢复。' : 'Your unsaved publication edits will be lost.'
          }
          label={zh ? '放弃并退出' : 'Discard and sign out'}
          onClose={() => leave(false)}
          onConfirm={exit}
          danger
        />
      )}
    </AdminContext.Provider>
  )
}
export default function Console() {
  const [session, accept] = useState<Session | null>(null)
  return session ? <Workspace session={session} exit={() => accept(null)} /> : <Gate accept={accept} />
}
