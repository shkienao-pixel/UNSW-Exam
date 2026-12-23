'use client'
import { useState } from 'react'
import { Folder, PenLine, Trash2, Plus } from 'lucide-react'
import { Button, Confirm, Dialog, Loading, Notice, Tool } from '@/design/ui'
import { useResource } from '@/hooks/useResource'
import { useLang } from '@/lib/i18n'
import { errorMessage } from '@/lib/http/client'
import { scopeSets } from '@/lib/http/courses'
import type { Artifact, ScopeSet } from '@/lib/types'
import FilePicker from './FilePicker'
import { customGroups, selectedFiles } from './selection'
import './sources.css'

type Page = { mode: 'list' } | { mode: 'create' } | { mode: 'rename' | 'remove' | 'files'; group: ScopeSet }
const home: Page = { mode: 'list' }
export default function Groups({
  courseId,
  files,
  close,
}: {
  courseId: string
  files: Artifact[]
  close: () => void
}) {
  const zh = useLang().lang === 'zh'
  const data = useResource(courseId, () => scopeSets.list(courseId))
  const groups = customGroups(data.data || [])
  const [page, navigate] = useState<Page>(home)
  const [busy, wait] = useState(false)
  const [name, write] = useState('')
  const [ids, choose] = useState<number[]>([])
  const [error, report] = useState('')
  const [success, notify] = useState('')
  function open(next: Page) {
    if (busy) return
    notify('')
    report('')
    write(next.mode === 'rename' ? next.group.name : '')
    choose(next.mode === 'files' ? selectedFiles(next.group.artifact_ids, files) : [])
    navigate(next)
  }
  async function submit() {
    if (busy || page.mode === 'list') return
    wait(true)
    report('')
    try {
      if (page.mode === 'remove') {
        const receipt = await scopeSets.delete(courseId, page.group.id)
        if (!receipt.ok)
          throw new Error(zh ? '删除未确认，请刷新。' : 'Delete not confirmed. Refresh to verify.')
        navigate(home)
        notify(zh ? '分组已删除，文件已保留。' : 'Group deleted. Files kept.')
      } else {
        const result =
          page.mode === 'create'
            ? await scopeSets.create(courseId, name.trim())
            : page.mode === 'rename'
              ? await scopeSets.rename(courseId, page.group.id, name.trim())
              : await scopeSets.updateItems(courseId, page.group.id, ids)
        if (
          result.course_id !== courseId ||
          !Number.isSafeInteger(result.id) ||
          !Array.isArray(result.artifact_ids)
        )
          throw new Error(zh ? '保存未确认。' : 'Save not confirmed.')
        if (page.mode === 'create') {
          choose([])
          navigate({ mode: 'files', group: result })
          notify(zh ? '已建好分组。选择要加入的文件。' : 'Group created. Choose files to include.')
        } else {
          navigate(home)
          notify(zh ? '分组已保存。' : 'Group saved.')
        }
      }
      await data.refresh()
    } catch (e) {
      report(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  if (page.mode === 'remove')
    return (
      <Confirm
        danger
        busy={busy}
        title={zh ? '删除这个分组？' : 'Delete this group?'}
        label={zh ? '删除分组' : 'Delete group'}
        error={error}
        detail={
          zh
            ? '仅移除分组“' + page.group.name + '”，保留全部原文件。'
            : 'Remove “' + page.group.name + '” and keep every file.'
        }
        onClose={() => open(home)}
        onConfirm={submit}
      />
    )
  const title =
    page.mode === 'list'
      ? zh
        ? '资料分组'
        : 'File groups'
      : page.mode === 'create'
        ? zh
          ? '新建分组'
          : 'New group'
        : page.mode === 'rename'
          ? zh
            ? '重命名分组'
            : 'Rename group'
          : zh
            ? '选择分组资料'
            : 'Choose group files'
  return (
    <Dialog title={title} width={510} busy={busy} onClose={close}>
      <div className="source-groups">
        <Notice tone="success">{success}</Notice>
        <Notice>{error}</Notice>
        {page.mode === 'list' ? (
          <>
            <p className="muted">
              {zh
                ? '把常用资料放在一起，生成闪卡、随堂练习或向 AI 提问时都能用。'
                : 'Reuse a set of files for flashcards, practice questions or AI help.'}
            </p>
            {data.error && (
              <Notice>
                {data.error}{' '}
                <button type="button" className="action-link" onClick={data.refresh}>
                  {zh ? '重试' : 'Retry'}
                </button>
              </Notice>
            )}
            {data.loading && !data.data ? (
              <Loading />
            ) : groups.length ? (
              <div className="source-scroll">
                {groups.map((group) => (
                  <div className="source-row" key={group.id}>
                    <button
                      className="source-link"
                      type="button"
                      disabled={busy}
                      onClick={() => open({ mode: 'files', group })}
                    >
                      <Folder size={19} color="var(--blue)" />
                      <span>
                        <b>{group.name}</b>
                        <small>
                          {selectedFiles(group.artifact_ids, files).length}
                          {zh ? ' 份可用资料' : ' available files'}
                        </small>
                      </span>
                    </button>
                    <Tool
                      disabled={busy}
                      label={(zh ? '重命名 ' : 'Rename ') + group.name}
                      onClick={() => open({ mode: 'rename', group })}
                    >
                      <PenLine size={16} />
                    </Tool>
                    <Tool
                      disabled={busy}
                      label={(zh ? '删除 ' : 'Delete ') + group.name}
                      onClick={() => open({ mode: 'remove', group })}
                    >
                      <Trash2 size={16} />
                    </Tool>
                  </div>
                ))}
              </div>
            ) : (
              !data.error && (
                <p className="fine">
                  {zh
                    ? '还没有分组。可以先按章节或考试范围建一个。'
                    : 'Try grouping files by chapter or exam.'}
                </p>
              )
            )}
            <Button
              className="tinted"
              disabled={busy || data.loading || !!data.error}
              onClick={() => open({ mode: 'create' })}
            >
              <Plus size={16} />
              {zh ? '新建分组' : 'Create group'}
            </Button>
          </>
        ) : (
          <form
            className="source-groups"
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            {page.mode === 'files' ? (
              <>
                <p className="source-title">{page.group.name}</p>
                {selectedFiles(page.group.artifact_ids, files).length !== page.group.artifact_ids.length && (
                  <Notice tone="warning">
                    {zh
                      ? '部分资料已不可用。保存时会移除这些文件。'
                      : 'Saving will remove files you can no longer access.'}
                  </Notice>
                )}
                <FilePicker files={files} selected={ids} onChange={choose} disabled={busy} />
              </>
            ) : (
              <label className="field">
                {zh ? '分组名称' : 'Group name'}
                <input
                  className="control"
                  required
                  maxLength={120}
                  value={name}
                  onChange={(e) => write(e.target.value)}
                  placeholder={zh ? '例如，期中复习' : 'Midterm revision'}
                  disabled={busy}
                />
              </label>
            )}
            <div className="sheet-actions">
              <Button onClick={() => open(home)} disabled={busy}>
                {zh ? '返回' : 'Back'}
              </Button>
              <Button
                type="submit"
                className="primary"
                busy={busy}
                disabled={page.mode !== 'files' && !name.trim()}
              >
                {page.mode === 'create'
                  ? zh
                    ? '创建并选文件'
                    : 'Create & select'
                  : zh
                    ? '保存分组'
                    : 'Save group'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  )
}
