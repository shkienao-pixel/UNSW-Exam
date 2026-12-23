'use client'
import { rates } from '@/features/credits/pricing'

import { useRouter, useSearchParams } from 'next/navigation'
import { validWeek } from '@/lib/studyWeek'
import { courseUrl } from '@/lib/navigation'
import { useState } from 'react'
import dynamic from 'next/dynamic'
import {
  FolderOpen,
  Code,
  Edit3,
  ExternalLink,
  File,
  Files,
  FileText,
  Globe,
  Lock,
  Search,
  Upload,
} from 'lucide-react'
import { Blank, Button, Loading, Notice, PageHead, Tool } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { useAuth } from '@/lib/auth-context'
import { useResource } from '@/hooks/useResource'
import { artifacts } from '@/lib/http/courses'
import type { Artifact, DocType } from '@/lib/types'
import { categories, categoryName, materialLink, materialWeek, filterFiles, mergeFiles } from './files'
import { UploadPanel } from './UploadPanel'
import { FileDialog, type FileAction } from './FileDialog'
import { WeekPicker } from './WeekPicker'
import './library.css'

const Groups = dynamic(() => import('@/features/sources/Groups'))
export function FileRow({ file, open }: { file: Artifact; open: (action: FileAction) => void }) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const { user } = useAuth()
  const own = file.uploaded_by === user?.id
  const number = materialWeek(file)
  const pdf = file.file_type === 'pdf'
  const Icon = pdf
    ? FileText
    : file.file_type === 'url'
      ? Globe
      : ['python', 'notebook'].includes(file.file_type)
        ? Code
        : File
  const url = materialLink(file)
  return (
    <li className="file-row">
      <span className={'file-glyph ' + (pdf ? 'pdf' : '')}>
        <Icon size={23} />
      </span>
      <div className="file-info">
        <h2>{file.file_name}</h2>
        <div className="cluster fine">
          <span>
            {zh ? categoryName(file.doc_type, 'zh') + ' · ' : ''}
            {categoryName(file.doc_type, 'en')}
          </span>
          {number > 0 && <span>{zh ? '第 ' + number + ' 周' : 'Week ' + number}</span>}
          <time dateTime={file.created_at}>
            {new Date(file.created_at).toLocaleDateString(zh ? 'zh-CN' : 'en-AU')}
          </time>
          {file.status === 'pending' && <span className="pill orange">{zh ? '审核中' : 'Pending'}</span>}
          {file.status === 'rejected' && <span className="pill red">{zh ? '未通过' : 'Rejected'}</span>}
        </div>
        {file.reject_reason && <p className="fine">{file.reject_reason}</p>}
      </div>
      <div className="cluster">
        {own && (
          <Tool
            label={(zh ? '修改分类 ' : 'Change category ') + file.file_name}
            onClick={() => open({ type: 'edit', file })}
          >
            <Edit3 size={16} />
          </Tool>
        )}
        {file.status === 'approved' && file.is_locked ? (
          <Button className="small tinted" onClick={() => open({ type: 'unlock', file })}>
            <Lock size={14} />
            {zh ? '解锁 · ' : 'Unlock · '}
            {rates.unlock_upload}
          </Button>
        ) : url && !file.is_locked ? (
          pdf ? (
            <Button className="small" onClick={() => open({ type: 'preview', file })}>
              {zh ? '预览' : 'Preview'}
            </Button>
          ) : (
            <>
              {file.status === 'approved' && (
                <Button className="small tinted" onClick={() => open({ type: 'preview', file })}>
                  {zh ? '学习' : 'Study'}
                </Button>
              )}
              <a className="btn small" rel="noopener noreferrer" target="_blank" href={url}>
                {zh ? '打开' : 'Open'}
                <ExternalLink size={14} />
              </a>
            </>
          )
        ) : file.status === 'approved' && file.is_locked === false ? (
          <Button className="small" onClick={() => open({ type: 'preview', file })}>
            {zh ? '重新获取链接' : 'Refresh link'}
          </Button>
        ) : file.status === 'approved' ? (
          <span className="fine">{zh ? '暂无链接' : 'No link'}</span>
        ) : null}
      </div>
    </li>
  )
}

export default function Library({ courseId }: { courseId: string }) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const [type, setType] = useState<DocType | 'all'>('all')
  const router = useRouter()
  const params = useSearchParams()
  const week = validWeek(params.get('week'))
  const from = params.get('from')
  const origin = from === 'planner' || from === 'library' ? '&from=' + from : ''
  function choose(value: number) {
    router.replace(courseUrl(courseId, 'resources') + origin + (value ? '&week=' + value : ''), {
      scroll: false,
    })
  }
  const [search, setSearch] = useState('')
  const [groups, manage] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [action, open] = useState<FileAction | null>(null)
  const approved = useResource(courseId, () => artifacts.list(courseId))
  const mine = useResource(courseId, async () => {
    const [pending, rejected] = await Promise.all([
      artifacts.own(courseId, 'pending'),
      artifacts.own(courseId, 'rejected'),
    ])
    return [...pending, ...rejected]
  })
  const rows = mergeFiles(approved.data ?? [], mine.data ?? [])
  const locked = rows.filter((row) => row.status === 'approved' && row.is_locked).length
  const byWeek = week ? rows.filter((file) => materialWeek(file) === week) : rows
  const filtered = filterFiles(byWeek, type, search)
  const retry = () => {
    void approved.refresh()
    void mine.refresh()
  }
  const update = (file: Artifact) => {
    const source = file.status === 'approved' ? approved : mine
    if (!source.data) {
      void source.refresh()
      return
    }
    source.mutate((items) => [file, ...items.filter((item) => item.id !== file.id)])
  }
  return (
    <>
      <PageHead
        title={zh ? '课程资料库' : 'Course library'}
        detail={
          zh ? '按类型浏览共享资料和自己的上传记录。' : 'Browse shared materials and track your uploads.'
        }
      >
        <div className="cluster file-actions">
          <Button
            onClick={() => manage(true)}
            disabled={!approved.data || approved.loading || !!approved.error}
          >
            <FolderOpen size={16} />
            {zh ? '资料分组' : 'File groups'}
          </Button>
          <Button className="primary" aria-expanded={uploadOpen} onClick={() => setUploadOpen(!uploadOpen)}>
            <Upload size={16} />
            {zh ? '上传文件' : 'Upload'}
          </Button>
          {!!locked && (
            <Button
              className="tinted"
              disabled={approved.loading}
              onClick={() => open({ type: 'all', count: locked })}
            >
              {zh ? '解锁全部' : 'Unlock all'} · {locked * rates.unlock_upload} {zh ? '积分' : 'credits'}
            </Button>
          )}
        </div>
      </PageHead>
      {groups && approved.data && (
        <Groups courseId={courseId} files={approved.data} close={() => manage(false)} />
      )}
      <div className="stack">
        <UploadPanel open={uploadOpen} courseId={courseId} onUpload={update} />
        <div className="file-filters">
          <label className="course-search">
            <Search size={16} />
            <input
              type="search"
              value={search}
              aria-label={zh ? '搜索文件' : 'Search files'}
              placeholder={zh ? '搜索文件名或资料类型' : 'File name or type'}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <WeekPicker files={rows} week={week} choose={choose} />
          <div className="file-types no-scrollbar">
            {(['all', ...categories] as const).map((key) => (
              <button key={key} type="button" aria-pressed={type === key} onClick={() => setType(key)}>
                {key === 'all' ? (zh ? '全部' : 'All') : categoryName(key, lang)}{' '}
                <span>{key === 'all' ? byWeek.length : byWeek.filter((a) => a.doc_type === key).length}</span>
              </button>
            ))}
          </div>
        </div>
        {(approved.error || mine.error) && (
          <Notice>
            {approved.error || mine.error}{' '}
            <button className="action-link" onClick={retry}>
              {zh ? '重试' : 'Retry'}
            </button>
          </Notice>
        )}
        {filtered.length ? (
          <ul className="panel library-list">
            {filtered.map((file) => (
              <FileRow key={file.id} open={open} file={file} />
            ))}
          </ul>
        ) : approved.loading || mine.loading ? (
          <Loading />
        ) : (
          !approved.error && (
            <Blank
              icon={Files}
              title={
                rows.length
                  ? zh
                    ? '没有匹配的资料'
                    : 'No matching files'
                  : zh
                    ? '还没有课程资料'
                    : 'No course materials yet'
              }
            >
              {rows.length ? (
                <Button
                  onClick={() => {
                    setSearch('')
                    setType('all')
                    choose(0)
                  }}
                >
                  {zh ? '清除筛选' : 'Clear filters'}
                </Button>
              ) : null}
            </Blank>
          )
        )}
      </div>
      {action && (
        <FileDialog
          action={action}
          courseId={courseId}
          onClose={() => open(null)}
          onChange={update}
          reload={retry}
        />
      )}
    </>
  )
}
