'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Eye, FileUp, NotebookPen, Sparkles } from 'lucide-react'
import { Button, Segments, Blank, Notice } from '@/design/ui'
import { useResource } from '@/hooks/useResource'
import { errorMessage } from '@/lib/http/client'
import Reader from '@/features/knowledge/Reader'
import { useAdmin, Action, CoursePicker, Results, Refresh } from './shared'
import { formatDate } from './api'
import {
  sourceText,
  blueprintItems,
  parseDraft,
  publishingAPI,
  emptyPublication,
  template,
  type Kind,
  type Publication,
} from './publishingModel'

type Draft = { text: string; timestamp: string | null }
type Operation = 'save' | 'publish' | 'hide' | 'remove' | 'refine' | 'discard'

export default function Publishing() {
  const { zh, courses, setDirty } = useAdmin()
  const [course, select] = useState('')
  const [kind, choose] = useState<Kind>('summary')
  const [drafts, store] = useState<Record<string, Draft>>({})
  const key = course + ':' + kind
  const value = courses.some((c) => c.id === course) ? course : ''
  function edit(draft?: Draft) {
    store((prev) => {
      const next = { ...prev }
      if (draft) next[key] = draft
      else delete next[key]
      return next
    })
  }
  const dirty = Object.keys(drafts).length
  useEffect(() => {
    setDirty(dirty > 0)
  }, [dirty, setDirty])
  return (
    <div className="stack">
      <CoursePicker value={value} select={select} />
      {value ? (
        <>
          <div className="admin-toolbar">
            <Segments<Kind>
              label={zh ? '内容类型' : 'Content type'}
              value={kind}
              onChange={choose}
              options={[
                ['summary', zh ? '知识摘要' : 'Summary'],
                ['outline', zh ? '复习大纲' : 'Outline'],
                ['blueprint', zh ? '计划蓝图' : 'Blueprint'],
              ]}
            />
            {dirty > 0 && (
              <span className="fine">
                {zh
                  ? dirty + ' 份修改尚未保存，退出管理后将丢失。'
                  : dirty + ' unsaved edits. Signing out discards them.'}
              </span>
            )}
          </div>
          <Editor course={value} kind={kind} key={key} draft={drafts[key]} edit={edit} />
        </>
      ) : (
        <Blank
          icon={BookOpen}
          title={zh ? '先选择课程，再编辑内容' : 'Select a course to edit its content'}
        />
      )}
    </div>
  )
}

function Editor({
  course,
  kind,
  draft,
  edit,
}: {
  course: string
  kind: Kind
  draft?: Draft
  edit: (next?: Draft) => void
}) {
  const { client, zh, lang, courses, message } = useAdmin()
  const blue = kind === 'blueprint'
  const api = useMemo(() => publishingAPI(client, course, kind), [client, course, kind])
  const state = useResource(course + ':' + kind, api.load)
  const row = state.data
  const input = useRef<HTMLInputElement>(null)
  const [preview, view] = useState(false)
  const [reading, wait] = useState(false)
  const [error, report] = useState('')
  const [op, show] = useState<Operation | null>(null)
  const saved = useMemo(() => (row ? sourceText(row) : ''), [row])
  const current = draft?.text ?? saved
  const parsed = useMemo(() => parseDraft(current, kind, zh), [current, kind, zh])
  const stale = !!draft && !!row && draft.timestamp !== row.updated_at
  const live = row?.status === 'published'
  const status = {
    draft: zh ? '草稿' : 'Draft',
    not_generated: zh ? '尚未创建' : 'Not created',
    published: blue ? (zh ? '已启用' : 'Active') : zh ? '已发布' : 'Published',
    hidden: zh ? '已下架' : 'Hidden',
  }
  const operations = {
    save: blue
      ? zh
        ? '保存蓝图'
        : 'Save blueprint'
      : live
        ? zh
          ? '更新线上内容'
          : 'Update published content'
        : zh
          ? '保存草稿'
          : 'Save draft',
    publish: zh ? '发布内容' : 'Publish',
    hide: zh ? '下架内容' : 'Unpublish',
    remove: zh ? '删除蓝图' : 'Delete blueprint',
    refine: zh ? 'AI 精炼' : 'AI refinement',
    discard: zh ? '放弃修改' : 'Discard changes',
  }
  const hints = {
    save: blue
      ? zh
        ? '保存后将用于生成本课程的复习计划。'
        : 'Saving updates the study plan for this course.'
      : live
        ? zh
          ? '已解锁此内容的学生会看到新版本。'
          : 'Students who unlocked this content will see the update.'
        : zh
          ? '保存为草稿，学生暂时看不到。'
          : 'This draft stays private.',
    publish: zh
      ? '发布后学生可以用积分解锁本次预览的内容。'
      : 'Students will be able to unlock this content with credits.',
    hide: zh ? '下架后，学生将无法查看此内容。' : 'Students will no longer be able to view this content.',
    remove: zh
      ? '删除后这门课无法根据蓝图生成复习计划。'
      : 'Deleting this blueprint stops plan generation for the course.',
    refine: zh
      ? '当前文本将发给 AI 处理并覆盖服务端版本，结果会存为草稿。已发布内容也会下架。'
      : 'This sends the text to AI and replaces the server version with a draft, including any published version.',
    discard: zh ? '将恢复服务器保存的版本。' : 'The server version will replace your edits.',
  }
  function change(text: string) {
    report('')
    if (text === saved) edit()
    else edit({ text, timestamp: draft ? draft.timestamp : (row?.updated_at ?? null) })
  }
  async function importFile(file: File) {
    wait(true)
    try {
      change(await file.text())
      view(false)
    } catch (e) {
      report(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  async function apply() {
    if (!row || !op) return
    if (op === 'discard') {
      edit()
      view(false)
      await state.refresh()
      return
    }
    const latest = await api.load()
    if (latest.updated_at !== row.updated_at || stale) {
      state.mutate(latest)
      throw new Error(
        zh
          ? '服务器内容已变化。请复制需要保留的修改，重新载入后再提交。'
          : 'The server copy has changed. Copy your edits and reload before saving.',
      )
    }
    let result: Publication
    if (op === 'remove') {
      await api.remove()
      result = emptyPublication
    } else if (op === 'refine') result = await api.refine(current)
    else if (op === 'hide') result = await api.save(undefined, 'hidden')
    else if (blue) result = await api.save(parsed.data)
    else
      result = await api.save(
        draft || !saved ? parsed.data : undefined,
        op === 'publish' || live ? 'published' : 'draft',
      )
    if (!result?.status || !result.content_json)
      throw new Error(
        zh ? '回执缺少内容，请重新载入核对。' : 'Missing content in response. Reload to verify.',
      )
    state.mutate(result)
    if (op !== 'hide') edit()
    view(op === 'refine' || op === 'publish')
    message(op === 'remove' ? (zh ? '蓝图已删除。' : 'Blueprint deleted.') : status[result.status])
  }
  return (
    <Results state={state}>
      {row && (
        <div className="stack">
          <div className="panel inset stack">
            <div className="admin-toolbar">
              <div className="cluster">
                <span className={'pill ' + (live ? 'green' : '')}>{status[row.status]}</span>
                {row.updated_at && <span className="fine">{formatDate(row.updated_at, lang)}</span>}
              </div>
              <div className="admin-actions">
                <Button className="small" onClick={() => view(!preview)} disabled={!preview && !parsed.data}>
                  {preview ? <NotebookPen size={16} /> : <Eye size={16} />}
                  {preview ? (zh ? '编辑' : 'Edit') : zh ? '预览' : 'Preview'}
                </Button>
                <Refresh busy={state.loading || reading} run={state.refresh} />
              </div>
            </div>
            {stale && (
              <Notice tone="warning">
                {zh
                  ? '服务器已有更新，当前修改仍留在编辑框中。请先复制所需内容，再放弃修改以获取最新版。'
                  : 'New version available. Copy your edits before discarding and reloading.'}
              </Notice>
            )}
            {preview && parsed.data ? (
              <div className="admin-preview">
                {blue ? <PlanPreview value={parsed.data} /> : <Reader raw={parsed.data} />}
              </div>
            ) : (
              <>
                <textarea
                  spellCheck={false}
                  className="control admin-editor"
                  aria-label={zh ? '课程内容编辑器' : 'Course editor'}
                  placeholder={
                    blue ? template : zh ? '粘贴 Markdown、HTML 或 JSON 内容' : 'Paste Markdown, HTML or JSON'
                  }
                  value={current}
                  disabled={reading}
                  onChange={(e) => change(e.target.value)}
                />
                <div className="admin-toolbar">
                  <div className="admin-actions">
                    <input
                      type="file"
                      ref={input}
                      hidden
                      accept={blue ? '.json' : '.txt,.md,.html,.json'}
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ''
                        if (file) void importFile(file)
                      }}
                    />
                    <Button className="small" busy={reading} onClick={() => input.current?.click()}>
                      <FileUp size={15} />
                      {zh ? '导入文件' : 'Import file'}
                    </Button>
                    {blue && !current && (
                      <Button className="small" onClick={() => change(template)}>
                        {zh ? '填入示例' : 'Use example'}
                      </Button>
                    )}
                    {!blue && (
                      <Button
                        className="tinted small"
                        disabled={!current.trim() || stale || reading}
                        onClick={() => show('refine')}
                      >
                        <Sparkles size={15} />
                        {operations.refine}
                      </Button>
                    )}
                  </div>
                  <span className="fine">
                    {parsed.format.toUpperCase()} · {current.length.toLocaleString()}{' '}
                    {zh ? '字符' : 'characters'}
                  </span>
                </div>
              </>
            )}
            <Notice>{parsed.error || error}</Notice>
          </div>
          <div className="admin-toolbar">
            <div className="admin-actions">
              {draft && (
                <Button disabled={reading} onClick={() => show('discard')}>
                  {operations.discard}
                </Button>
              )}
              {blue && live && (
                <Button className="danger" disabled={reading || stale} onClick={() => show('remove')}>
                  {operations.remove}
                </Button>
              )}
              {!blue && live && !draft && <Button onClick={() => show('hide')}>{operations.hide}</Button>}
            </div>
            <div className="admin-actions">
              <Button
                className={blue || live ? 'primary' : 'tinted'}
                disabled={!draft || !parsed.data || reading || stale}
                onClick={() => show('save')}
              >
                {operations.save}
              </Button>
              {!blue && !live && (
                <Button
                  className="primary"
                  disabled={!parsed.data || reading || stale}
                  onClick={() => show('publish')}
                >
                  {operations.publish}
                </Button>
              )}
            </div>
          </div>
          {op && (
            <Action
              title={operations[op]}
              label={zh ? '确认' : 'Confirm'}
              onClose={() => show(null)}
              danger={op === 'remove' || op === 'hide' || op === 'discard'}
              commit={apply}
            >
              <strong>
                {courses.find((c) => c.id === course)?.code} · {operations[op]}
              </strong>
              <Notice tone={op === 'refine' || live || op === 'discard' ? 'warning' : 'info'}>
                {hints[op]}
              </Notice>
            </Action>
          )}
        </div>
      )}
    </Results>
  )
}
function PlanPreview({ value }: { value: Record<string, unknown> }) {
  const { zh } = useAdmin()
  return (
    <div className="stack">
      {(['knowledge_points', 'papers'] as const).map((k) => {
        const rows = blueprintItems(value, k)
        return (
          <section key={k}>
            <h2 className="section-title">
              {k === 'papers' ? (zh ? '试卷' : 'Papers') : zh ? '知识点' : 'Knowledge points'} · {rows.length}
            </h2>
            <ul className="admin-panel">
              {rows.map((item) => (
                <li key={item.id}>
                  <code className="admin-code">{item.id}</code> · {item.title}{' '}
                  {item.topic && <span className="pill">{item.topic}</span>}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
