'use client'
import { CourseScope } from '@/components/CourseTitle'
import { Picker } from '@/design/Picker'
import { courseOption } from '@/lib/course-names'
import { Component, useState, useEffect, useMemo, useImperativeHandle, type ReactNode, type Ref } from 'react'
import dynamic from 'next/dynamic'
import { ChevronLeft, ChevronRight, NotebookPen, Plus } from 'lucide-react'
import { notes } from '@/lib/http/review'
import { errorMessage } from '@/lib/http/client'
import { sessionKey } from '@/lib/session'
import { useAuth } from '@/lib/auth-context'
import { useLang } from '@/lib/i18n'
import { useWorkspace } from '@/features/workspace/Workspace'
import { useResource } from '@/hooks/useResource'
import { useDock } from '@/features/windows/Dock'
import { ToolWindow } from '@/features/windows/ToolWindow'
import { Button, Loading, Notice, Tool } from '@/design/ui'
import { emitNotesChanged } from '@/lib/ui-sync'
import {
  cacheNote,
  cachedNote,
  lastPage,
  maxPages,
  noteKey,
  SaveQueue,
  sameDocument,
  type PageKey,
  type Blocks,
  type WriteState,
} from './saveQueue'
import './notebook.css'

const Editor = dynamic(() => import('./Editor'), { ssr: false, loading: () => <Loading /> })
class DocumentBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

type Address = PageKey & { total: number }
export type FinishNotes = (after: () => void) => Promise<void>
type Reading = {
  courseId: string
  close: () => void
  reveal: () => void
  finish: Ref<FinishNotes>
}
function Sheet({
  address,
  switchTo,
  reading,
}: {
  address: Address
  switchTo: (value: Address) => void
  reading?: Reading
}) {
  const zh = useLang().lang === 'zh'
  const { mine } = useWorkspace()
  const dock = useDock()
  const closeNotes = reading?.close ?? dock.closeNotes
  const { course, page, total, guest } = address
  const notebook = mine.find((c) => c.id === course)
  const key = noteKey(address)
  const [backup] = useState(() => cachedNote(key))
  const [recover, setRecover] = useState<boolean>()
  const [moving, wait] = useState(false)
  const [uploading, track] = useState(false)
  const [state, setState] = useState<WriteState>('idle')
  const [error, report] = useState('')
  const [cached, mark] = useState(!!backup)
  const scope = useResource(guest ? null : (course ?? 'global'), () => notes.getPages(course))
  const loaded = useResource(key, async () => {
    if (guest) return backup ?? []
    const row = await notes.getBlock(course, page)
    if (!Array.isArray(row.content)) throw new Error(zh ? '无法读取笔记。' : 'Unreadable note.')
    return row.content
  })
  const max = useMemo(
    () => Math.max(total, page, lastPage(scope.data?.pages ?? [], address)),
    [total, page, scope.data, address],
  )
  const queue = useMemo(() => {
    const session = sessionKey()
    return new SaveQueue(
      async (blocks) => {
        if (guest) {
          if (!cacheNote(key, blocks))
            throw new Error(zh ? '浏览器无法保存草稿。' : 'Could not store the draft.')
          return
        }
        // Never submit the previous account's buffer using a new sign-in.
        if (!session || session !== sessionKey())
          throw new Error(zh ? '登录状态已变化，请重新打开笔记。' : 'Session changed. Reopen your notes.')
        const result = await notes.saveBlock(blocks, course, page)
        if (!result.ok) throw new Error(zh ? '笔记未保存。' : 'Unable to save note.')
        emitNotesChanged({ courseId: course })
      },
      (status, reason) => {
        setState(status)
        report(reason ? errorMessage(reason) : '')
        if (status === 'saved' && !guest) cacheNote(key, null)
      },
    )
  }, [course, guest, key, page])
  useEffect(() => {
    const flush = () => {
      if (document.hidden && queue.dirty) void queue.flush()
    }
    const guard = (e: BeforeUnloadEvent) => {
      if (queue.dirty) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('beforeunload', guard)
    return () => {
      queue.dispose()
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('beforeunload', guard)
    }
  }, [queue])
  function edit(blocks: Blocks) {
    mark(cacheNote(key, blocks))
    queue.edit(blocks)
  }
  async function leave(target?: Address, after = closeNotes) {
    if (moving || uploading) {
      reading?.reveal()
      return
    }
    wait(true)
    if (!(await queue.flush())) {
      wait(false)
      reading?.reveal()
      return
    }
    if (target) switchTo(target)
    else after()
  }
  // Both the file dialog and the note panel must wait for the same queued writes.
  useImperativeHandle(reading?.finish, () => (after) => leave(undefined, after))
  function go(n: number) {
    if (n === page || n < 1 || n > maxPages) return
    void leave({ ...address, page: n, total: Math.max(max, n) })
  }
  const locked = moving || uploading
  const acknowledged = useMemo(
    () => !!(backup && loaded.data && sameDocument(backup, loaded.data)),
    [backup, loaded.data],
  )
  useEffect(() => {
    if (!guest && acknowledged && sameDocument(cachedNote(key), backup)) cacheNote(key, null)
  }, [acknowledged, backup, guest, key])
  const conflict = !!(backup && !guest && recover === undefined && loaded.data && !acknowledged)
  const labels: Record<WriteState, string> = {
    idle: guest ? (zh ? '访客草稿' : 'Guest draft') : zh ? '自动保存' : 'Auto-save',
    pending: zh ? '待保存' : 'Unsaved',
    saving: zh ? '保存中…' : 'Saving…',
    saved: guest ? (zh ? '已暂存' : 'On device') : zh ? '已保存' : 'Saved',
    error: zh ? '尚未保存' : 'Unsaved',
  }
  const content = (
    <>
      <div className="window-scope">
        {reading && notebook ? (
          <CourseScope course={notebook} />
        ) : (
          <Picker
            wide
            label={zh ? '选择笔记本' : 'Notebook'}
            className="scope-picker"
            trigger={notebook && <CourseScope course={notebook} />}
            value={course ?? ''}
            disabled={locked}
            onChange={(val) => void leave({ ...address, course: val || undefined, page: 1, total: 1 })}
            options={[{ value: '', label: zh ? '通用笔记' : 'General notes' }, ...mine.map(courseOption)]}
          />
        )}
        <span className={'fine note-state ' + state} role="status">
          {uploading ? (zh ? '上传中…' : 'Uploading…') : labels[state]}
        </span>
      </div>
      {guest && (
        <p className="fine guest-note">
          {zh ? '访客笔记仅暂存在此标签页，关闭标签页后清除。' : 'Guest notes last until you close this tab.'}
        </p>
      )}
      {error && (
        <Notice>
          {error}{' '}
          <button className="action-link" onClick={() => void queue.flush()}>
            {zh ? '重试保存' : 'Retry save'}
          </button>
          {cached && (
            <button className="action-link" onClick={closeNotes}>
              {zh ? '暂存至本标签页并关闭' : 'Keep a draft in this tab'}
            </button>
          )}
        </Notice>
      )}
      {scope.error && (
        <Notice>
          {scope.error}{' '}
          <button className="action-link" onClick={scope.refresh}>
            {zh ? '重试页码' : 'Reload pages'}
          </button>
        </Notice>
      )}
      <div className="window-scroll note-canvas">
        {loaded.loading ? (
          <Loading />
        ) : !loaded.data ? (
          <Notice>
            {loaded.error}{' '}
            <button className="action-link" onClick={loaded.refresh}>
              {zh ? '重新加载' : 'Reload'}
            </button>
          </Notice>
        ) : conflict && backup ? (
          <div className="inset stack">
            <h3 className="section-title">{zh ? '有一份未同步的草稿' : 'Unsynced draft'}</h3>
            <p className="muted">
              {zh
                ? '上次的更改保留在此标签页。恢复后会保存到当前笔记页。'
                : 'Restoring will save the edits from this tab to this page.'}
            </p>
            <Button
              className="primary"
              onClick={() => {
                setRecover(true)
                edit(backup)
              }}
            >
              {zh ? '恢复本地草稿' : 'Restore draft'}
            </Button>
            <Button
              onClick={() => {
                cacheNote(key, null)
                setRecover(false)
              }}
            >
              {zh ? '放弃草稿，使用云端内容' : 'Discard draft and load saved note'}
            </Button>
          </div>
        ) : (
          <DocumentBoundary
            fallback={
              <Notice>
                {zh
                  ? '无法显示这页笔记，原内容已保留。'
                  : 'Cannot display this page. Saved content is unchanged.'}
              </Notice>
            }
          >
            <Editor
              initial={recover && backup ? backup : loaded.data}
              guest={guest}
              change={edit}
              disabled={moving}
              uploading={track}
            />
          </DocumentBoundary>
        )}
      </div>
      <div className="note-pages">
        <Tool
          label={zh ? '上一页' : 'Previous page'}
          onClick={() => go(page - 1)}
          disabled={locked || page <= 1}
        >
          <ChevronLeft size={18} />
        </Tool>
        <Picker<number>
          label={zh ? '笔记页码' : 'Page number'}
          className="page-picker"
          disabled={locked}
          value={page}
          onChange={go}
          options={Array.from({ length: max }, (_, i) => ({
            value: i + 1,
            label: (zh ? '第 ' + (i + 1) + ' 页' : 'Page ' + (i + 1)) + ' / ' + max,
          }))}
        />
        <Tool
          label={zh ? '下一页' : 'Next page'}
          onClick={() => go(page + 1)}
          disabled={locked || page >= max}
        >
          <ChevronRight size={18} />
        </Tool>
        <Button
          className="small tinted"
          onClick={() => go(max + 1)}
          disabled={locked || max >= maxPages || scope.loading || !!scope.error}
        >
          <Plus size={16} />
          {zh ? '新增一页' : 'New page'}
        </Button>
      </div>
    </>
  )
  if (reading)
    return (
      <section aria-label={zh ? '课程笔记' : 'Course notes'} className="notes-window reading-notes">
        {content}
      </section>
    )
  return (
    <ToolWindow
      kind="notes"
      title={zh ? '笔记' : 'Notes'}
      icon={<NotebookPen size={18} />}
      close={() => void leave()}
      busy={locked}
    >
      {content}
    </ToolWindow>
  )
}

export default function Notebook({ reading }: { reading?: Reading }) {
  const { note } = useDock()
  const { user } = useAuth()
  const { mine, guest } = useWorkspace()
  const [address, move] = useState<Address>(() => ({
    user: user!.id,
    course: reading?.courseId ?? mine.find((c) => c.id === note?.courseId)?.id,
    page: 1,
    total: 1,
    guest,
  }))
  if (
    reading &&
    (guest ||
      address.user !== user?.id ||
      address.course !== reading.courseId ||
      !mine.some((c) => c.id === reading.courseId))
  )
    return null
  return <Sheet key={noteKey(address)} address={address} switchTo={move} reading={reading} />
}
