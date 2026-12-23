'use client'
import { Picker } from '@/design/Picker'
import { courseOption, courseLabel, courseMatches } from '@/lib/course-names'
import { createContext, useContext, useState, type ReactNode } from 'react'
import { Search, X, RefreshCw } from 'lucide-react'
import { Button, Dialog, Notice, Tool, Loading, Blank } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { errorMessage } from '@/lib/http/client'
import type { AdminClient, Course } from './api'

export const AdminContext = createContext<{
  client: AdminClient
  courses: Course[]
  setCourses: (rows: Course[]) => void
  message: (text: string) => void
  setDirty: (dirty: boolean) => void
  setUploading: (busy: boolean) => void
} | null>(null)
export function useAdmin() {
  const ctx = useContext(AdminContext)
  if (!ctx) throw new Error('Missing administration context')
  const { lang } = useLang()
  return { ...ctx, lang, zh: lang === 'zh' }
}
export function Action({
  title,
  label,
  onClose,
  commit,
  children,
  disabled,
  danger,
  width,
}: {
  title: string
  label: string
  onClose: () => void
  commit: () => Promise<unknown>
  children: ReactNode
  disabled?: boolean
  danger?: boolean
  width?: number
}) {
  const { zh } = useAdmin()
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  async function submit() {
    if (disabled || busy) return
    wait(true)
    report('')
    try {
      await commit()
      onClose()
    } catch (e) {
      report(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Dialog title={title} onClose={onClose} width={width} busy={busy}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <fieldset className="stack" disabled={busy}>
          {children}
        </fieldset>
        <Notice>{error}</Notice>
        <div className="sheet-actions">
          <Button disabled={busy} onClick={onClose}>
            {zh ? '取消' : 'Cancel'}
          </Button>
          <Button
            type="submit"
            busy={busy}
            disabled={disabled}
            className={danger ? 'destructive' : 'primary'}
          >
            {label}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

export function Find({ value, set, label }: { value: string; set: (s: string) => void; label: string }) {
  const { zh } = useAdmin()
  return (
    <div className="course-search">
      <Search size={17} className="muted" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      {value && (
        <Tool label={zh ? '清除搜索' : 'Clear search'} onClick={() => set('')}>
          <X size={15} />
        </Tool>
      )}
    </div>
  )
}
export function Refresh({ run, busy }: { run: () => void; busy?: boolean }) {
  const { zh } = useAdmin()
  return (
    <Tool label={zh ? '刷新' : 'Refresh'} disabled={busy} onClick={run}>
      <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
    </Tool>
  )
}
export function CoursePicker({
  value,
  select,
  disabled,
}: {
  value: string
  select: (s: string) => void
  disabled?: boolean
}) {
  const { courses, zh } = useAdmin()
  const [query, set] = useState('')
  const found = courses.filter((c) => c.id === value || courseMatches(c, query))
  const selected = found.find((c) => c.id === value)
  return (
    <div className="admin-course-picker">
      <Picker
        wide
        disabled={disabled}
        label={zh ? '选择课程' : 'Choose a course'}
        value={value}
        trigger={selected ? courseLabel(selected) : undefined}
        onChange={select}
        placeholder={zh ? '选择一门课程' : 'Choose a course'}
        options={found.map(courseOption)}
      />
      <Find value={query} set={set} label={zh ? '筛选课程列表' : 'Filter courses'} />
    </div>
  )
}
export function Results({
  state,
  children,
  empty,
}: {
  state: { loading: boolean; error: string; refresh: () => void; data: unknown }
  children?: ReactNode
  empty?: boolean
}) {
  const { zh } = useAdmin()
  if (state.loading && !state.data) return <Loading />
  return (
    <>
      {state.error && (
        <Notice>
          {state.error}{' '}
          <button className="action-link" onClick={state.refresh}>
            {zh ? '重试' : 'Retry'}
          </button>
        </Notice>
      )}
      {state.data != null &&
        (empty ? <Blank title={zh ? '暂无符合条件的记录' : 'No matching records'} /> : children)}
    </>
  )
}
export function Metrics({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="panel admin-metrics">
      {items.map(([name, val]) => (
        <div key={name}>
          <dt className="fine">{name}</dt>
          <dd>{val}</dd>
        </div>
      ))}
    </dl>
  )
}
