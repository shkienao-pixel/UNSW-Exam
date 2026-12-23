'use client'
import { useState } from 'react'
import { BookOpen, Check, ChevronDown, Folder, NotebookText, Sparkles } from 'lucide-react'
import { Dialog, Loading, Notice } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { scopeSets } from '@/lib/http/courses'
import { useResource } from '@/hooks/useResource'
import { customGroups, sourceName, type QuestionSources } from './selection'
import './sources.css'

export default function SourceMenu({
  courseId,
  value,
  set,
  busy,
}: {
  courseId: string
  value: QuestionSources
  set: (item: QuestionSources) => void
  busy: boolean
}) {
  const zh = useLang().lang === 'zh'
  const [open, show] = useState(false)
  const groups = useResource(open ? courseId : null, () => scopeSets.list(courseId))
  const options = [
    {
      selection: 'all' as const,
      icon: Sparkles,
      detail: zh ? '根据问题和对话回答，不检索课程资料。' : 'Use this conversation without searching files.',
    },
    {
      selection: 'materials' as const,
      icon: BookOpen,
      detail: zh ? '检索你能打开的课程文件。' : 'Search course files you can access.',
    },
    {
      selection: 'revision' as const,
      icon: NotebookText,
      detail: zh ? '只查分类为复习总结的文件。' : 'Only search files marked as revision notes.',
    },
    ...customGroups(groups.data || []).map((row) => ({
      selection: row.id,
      name: row.name,
      icon: Folder,
      disabled: !row.artifact_ids.length,
      detail: row.artifact_ids.length + (zh ? ' 份文件' : ' files'),
    })),
  ]
  const title = zh ? '问答资料范围' : 'Question sources'
  const selected = sourceName(value, zh)
  return (
    <>
      <button
        type="button"
        className="source-trigger"
        aria-haspopup="dialog"
        aria-label={title + ' · ' + selected}
        data-active={value.selection !== 'all'}
        disabled={busy}
        onClick={() => show(true)}
      >
        <span>{selected}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <Dialog title={title} onClose={() => show(false)}>
          <div className="source-groups">
            <div className="source-scroll">
              {options.map((option) => {
                const { icon: Icon, selection, detail } = option
                const name = 'name' in option ? option.name : undefined
                const active = value.selection === selection
                return (
                  <button
                    type="button"
                    className="source-row"
                    key={selection}
                    disabled={'disabled' in option && option.disabled}
                    aria-pressed={active}
                    onClick={() => {
                      set({ selection, name })
                      show(false)
                    }}
                  >
                    <Icon size={18} />
                    <span>
                      <b>{sourceName({ selection, name }, zh)}</b>
                      <small>{detail}</small>
                    </span>
                    {active && <Check size={18} />}
                  </button>
                )
              })}
            </div>
            {groups.loading && <Loading />}
            {groups.error && (
              <Notice>
                {groups.error}{' '}
                <button type="button" className="action-link" onClick={groups.refresh}>
                  {zh ? '重试' : 'Retry'}
                </button>
              </Notice>
            )}
            <p className="fine">
              {zh
                ? '在课程资料中管理分组。指定范围没有可用内容时不会扣积分。'
                : 'Manage groups under Files. No charge if your selection has no usable material.'}
            </p>
          </div>
        </Dialog>
      )}
    </>
  )
}
