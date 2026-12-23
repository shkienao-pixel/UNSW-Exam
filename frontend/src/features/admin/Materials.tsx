'use client'
import { Picker } from '@/design/Picker'
import { useState } from 'react'
import {
  BookOpen,
  DatabaseZap,
  ExternalLink,
  FileSearch,
  FileText,
  Link2,
  Pencil,
  Trash2,
  Upload,
} from 'lucide-react'
import { Button, Tool, Blank, Segments } from '@/design/ui'
import { useResource } from '@/hooks/useResource'
import type { DocType } from '@/lib/types'
import { categories, categoryName, fileUrl } from '@/features/resources/files'
import { UploadPanel } from '@/features/resources/UploadPanel'
import '@/features/resources/library.css'
import { useAdmin, CoursePicker, Find, Refresh, Results } from './shared'
import { idPart, formatDate, type Material } from './api'
import { filterMaterials, type Bucket } from './materialsModel'
import { Extraction, Questions } from './Extraction'
import { MaterialActions, type FileAction } from './MaterialActions'

export default function Materials() {
  const { zh, courses, setUploading } = useAdmin()
  const [course, select] = useState('')
  const [busy, lock] = useState(false)
  const value = courses.some((c) => c.id === course) ? course : ''
  return (
    <div className="stack">
      <CoursePicker value={value} select={select} disabled={busy} />
      {value ? (
        <Files
          course={value}
          key={value}
          lock={(v) => {
            lock(v)
            setUploading(v)
          }}
        />
      ) : (
        <Blank icon={BookOpen} title={zh ? '先选择要管理的课程' : 'Choose a course to review materials'} />
      )}
    </div>
  )
}
function Files({ course, lock }: { course: string; lock: (v: boolean) => void }) {
  const { lang, zh, client } = useAdmin()
  const [status, choose] = useState<Material['status']>('pending')
  const [category, setCategory] = useState<DocType | 'all'>('all')
  const [bucket, setBucket] = useState<Bucket | 'all'>('all')
  const [query, set] = useState('')
  const [upload, toggle] = useState(false)
  const [action, perform] = useState<FileAction | null>(null)
  const [paper, preview] = useState<Material | null>(null)
  const [run, track] = useState(0)
  const coursePath = '/admin/courses/' + idPart(course)
  const path = '/admin/artifacts?status=' + status + '&course_id=' + idPart(course)
  const files = useResource(path, () => client.get<Material[]>(path))
  const rows = filterMaterials(files.data ?? [], query, category, bucket)
  const processing = files.data?.some((r) => r.extraction_status === 'extracting')
  function uploaded(file: Material) {
    if (status === 'approved') files.mutate((old) => [file, ...old.filter((r) => r.id !== file.id)])
    if (file.doc_type === 'past_exam') track((n) => n + 1)
  }
  return (
    <div className="stack">
      <div className="admin-toolbar">
        <Segments<Material['status']>
          label={zh ? '审核状态' : 'Approval status'}
          value={status}
          onChange={choose}
          options={[
            ['pending', zh ? '待审' : 'Pending'],
            ['approved', zh ? '已通过' : 'Approved'],
            ['rejected', zh ? '已驳回' : 'Rejected'],
          ]}
        />
        <div className="cluster">
          <Button className="tinted small" onClick={() => perform({ kind: 'link' })}>
            <Link2 size={15} />
            {zh ? '添加链接' : 'Add link'}
          </Button>
          <Button className="primary small" onClick={() => toggle(!upload)} aria-expanded={upload}>
            <Upload size={15} />
            {upload ? (zh ? '收起上传' : 'Hide uploads') : zh ? '上传资料' : 'Upload'}
          </Button>
          <Refresh run={files.refresh} busy={files.loading} />
        </div>
      </div>
      <UploadPanel
        courseId={course}
        open={upload}
        onBusyChange={lock}
        onUpload={uploaded}
        hint={
          zh
            ? '管理员上传的资料会直接共享，单份不超过 50 MB。'
            : 'Admin uploads are immediately shared. Up to 50 MB per file.'
        }
        upload={async (_id, file, doc) => {
          const payload = new FormData()
          payload.append('file', file)
          payload.append('doc_type', doc)
          return client.post<Material>(coursePath + '/artifacts', payload)
        }}
      />
      <div className="admin-toolbar admin-file-filters">
        <Find value={query} set={set} label={zh ? '搜索文件' : 'Find a file'} />
        <Picker<DocType | 'all'>
          label={zh ? '筛选分类' : 'Filter category'}
          value={category}
          onChange={setCategory}
          options={[
            { value: 'all', label: zh ? '全部分类' : 'All categories' },
            ...categories.map((k) => ({ value: k, label: categoryName(k, lang) })),
          ]}
        />
        {category === 'lecture' && (
          <Picker<Bucket | 'all'>
            label={zh ? '筛选周次' : 'Filter weeks'}
            value={bucket}
            onChange={setBucket}
            options={[
              { value: 'all', label: zh ? '全部周次' : 'All weeks' },
              { value: 'w1_3', label: 'W1 – W3' },
              { value: 'w4_6', label: 'W4 – W6' },
              { value: 'w7_9', label: 'W7 – W9' },
              { value: 'review', label: zh ? '复习' : 'Review' },
            ]}
          />
        )}
      </div>
      {(run > 0 || processing) && <Extraction key={run} prefix={coursePath} refresh={files.refresh} />}
      <Results state={files} empty={!rows.length}>
        <ul className="panel admin-panel">
          {rows.map((file) => {
            const url = fileUrl(file.storage_url)
            const extracting = file.extraction_status === 'extracting'
            return (
              <li key={file.id}>
                <div className="admin-row">
                  <span className="admin-icon">
                    {file.file_type === 'url' ? <Link2 size={20} /> : <FileText size={20} />}
                  </span>
                  <div className="admin-info">
                    <strong>{file.file_name}</strong>
                    <p className="fine">
                      {categoryName(file.doc_type, lang)}
                      {file.week ? ' · W' + file.week : ''} · {formatDate(file.created_at, lang, true)}
                    </p>
                    {file.reject_reason && <p className="fine">{file.reject_reason}</p>}
                  </div>
                  <div className="admin-actions">
                    {url && (
                      <a href={url} className="btn small" rel="noopener noreferrer" target="_blank">
                        {zh ? '查看' : 'View'}
                        <ExternalLink size={13} />
                      </a>
                    )}
                    {status !== 'approved' && (
                      <Button className="tinted small" onClick={() => perform({ kind: 'approve', file })}>
                        {zh ? '通过' : 'Approve'}
                      </Button>
                    )}
                    {status !== 'rejected' && (
                      <Button className="small" onClick={() => perform({ kind: 'reject', file })}>
                        {zh ? '驳回' : 'Reject'}
                      </Button>
                    )}
                    <Tool
                      label={zh ? '修改分类和周次' : 'Edit classification'}
                      onClick={() => perform({ kind: 'edit', file })}
                    >
                      <Pencil size={15} />
                    </Tool>
                    <Tool
                      className="danger"
                      label={zh ? '删除资料' : 'Delete material'}
                      onClick={() => perform({ kind: 'delete', file })}
                    >
                      <Trash2 size={15} />
                    </Tool>
                  </div>
                </div>
                {file.doc_type === 'past_exam' && status === 'approved' && (
                  <div className="admin-actions mt-3">
                    {file.extraction_status && (
                      <span className={'pill ' + (file.extraction_status === 'done' ? 'green' : 'orange')}>
                        {extracting
                          ? zh
                            ? '提取中'
                            : 'Processing'
                          : file.extraction_status === 'done'
                            ? zh
                              ? '已提取'
                              : 'Extracted'
                            : zh
                              ? '提取失败'
                              : 'Failed'}
                      </span>
                    )}
                    <Button className="small" onClick={() => preview(file)}>
                      {zh ? '查看试题' : 'Questions'}
                    </Button>
                    <Button
                      className="small"
                      disabled={extracting}
                      onClick={() => perform({ kind: 'extract', file })}
                    >
                      {zh ? '重新提取' : 'Re-extract'}
                    </Button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </Results>
      {status === 'approved' && (
        <div className="admin-actions">
          <Button className="small" onClick={() => perform({ kind: 'reindex' })}>
            <DatabaseZap size={15} />
            {zh ? '重建课程索引' : 'Rebuild index'}
          </Button>
          <Button
            className="small"
            disabled={!!processing || !files.data?.some((f) => f.doc_type === 'past_exam')}
            onClick={() => perform({ kind: 'extract-all' })}
          >
            <FileSearch size={15} />
            {zh ? '重新提取全部试卷' : 'Re-extract all papers'}
          </Button>
        </div>
      )}
      {paper && <Questions file={paper} onClose={() => preview(null)} />}
      {action && (
        <MaterialActions
          task={action}
          course={course}
          onClose={() => perform(null)}
          changed={files.refresh}
          track={() => track((n) => n + 1)}
        />
      )}
    </div>
  )
}
