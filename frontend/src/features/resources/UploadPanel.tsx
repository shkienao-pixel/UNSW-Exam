'use client'
import { Picker } from '@/design/Picker'
import { useRef, useState } from 'react'
import { Check, CloudUpload, LoaderCircle, X } from 'lucide-react'
import { Button } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { errorMessage } from '@/lib/http/client'
import { artifacts } from '@/lib/http/courses'
import type { Artifact, DocType } from '@/lib/types'
import { acceptedFiles, categories, categoryName } from './files'

interface QueueItem {
  id: number
  file: File
  category: DocType
  state: 'waiting' | 'uploading' | 'done' | 'failed'
  error?: string
}

export function FileCategory({
  value,
  set,
  disabled,
}: {
  value: DocType
  set: (c: DocType) => void
  disabled?: boolean
}) {
  const { lang } = useLang()
  return (
    <Picker<DocType>
      disabled={disabled}
      label={lang === 'zh' ? '资料分类' : 'Category'}
      value={value}
      onChange={set}
      options={categories.map((c) => ({ value: c, label: categoryName(c, lang) }))}
    />
  )
}

export function UploadPanel({
  courseId,
  open,
  onUpload,
  upload = artifacts.upload,
  onBusyChange,
  hint,
}: {
  courseId: string
  open: boolean
  upload?: (id: string, file: File, category: DocType) => Promise<Artifact>
  onBusyChange?: (value: boolean) => void
  hint?: string
  onUpload: (file: Artifact) => void
}) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const input = useRef<HTMLInputElement>(null)
  const counter = useRef(0)
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [type, setType] = useState<DocType>('lecture')
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  function update(id: number, state: QueueItem['state'], error?: string) {
    setQueue((list) => list.map((item) => (item.id === id ? { ...item, state, error } : item)))
  }
  async function send(items: QueueItem[]) {
    if (lock.current || items.length === 0) return
    lock.current = true
    setBusy(true)
    onBusyChange?.(true)
    try {
      for (const item of items) {
        update(item.id, 'uploading')
        try {
          if (item.file.size > 50 * 1024 * 1024) throw new Error(zh ? '文件超过 50 MB' : 'File exceeds 50 MB')
          const uploaded = await upload(courseId, item.file, item.category)
          onUpload(uploaded)
          update(item.id, 'done')
        } catch (error) {
          update(item.id, 'failed', errorMessage(error))
        }
      }
    } finally {
      lock.current = false
      setBusy(false)
      onBusyChange?.(false)
    }
  }
  function add(files: FileList | null) {
    if (lock.current || !files?.length) return
    const items = Array.from(files, (file) => ({
      id: ++counter.current,
      file,
      category: type,
      state: 'waiting' as const,
    }))
    setQueue((list) => [...list, ...items])
    void send(items)
  }
  const failed = queue.filter((item) => item.state === 'failed')
  return (
    <section hidden={!open} className="panel inset stack file-upload">
      <div className="spread">
        <div>
          <h2 className="section-title">{zh ? '上传课程资料' : 'Upload files'}</h2>
          <p className="fine mt-1">
            {hint ??
              (zh
                ? '先选择分类，文件通过审核后会在课程里共享。'
                : 'Choose a category. Approved uploads are shared with the course.')}
          </p>
        </div>
        <FileCategory value={type} set={setType} disabled={busy} />
      </div>
      <input
        type="file"
        accept={acceptedFiles}
        ref={input}
        multiple
        hidden
        onChange={(e) => {
          add(e.target.files)
          e.target.value = ''
        }}
      />
      <button
        className={'drop-area' + (over ? ' over' : '')}
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          if (!busy) setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          add(e.dataTransfer.files)
        }}
      >
        <CloudUpload size={30} />
        <b>{zh ? '选择文件或拖到这里' : 'Choose files or drop them here'}</b>
        <span className="fine">
          PDF · DOCX · DOC · PY · TXT · IPYNB · 50 MB {zh ? '以内 / 份' : 'per file'}
        </span>
      </button>
      {!!queue.length && (
        <div className="stack" aria-live="polite">
          <div className="spread">
            <span>
              {queue.filter((row) => row.state === 'done').length} / {queue.length}{' '}
              {zh ? '上传完成' : 'uploaded'}
            </span>
            <div className="cluster">
              {failed.length > 0 && (
                <Button className="small tinted" disabled={busy} onClick={() => send(failed)}>
                  {zh ? '重试失败项' : 'Retry failed'}
                </Button>
              )}
              <Button className="small" disabled={busy} onClick={() => setQueue([])}>
                {zh ? '清空队列' : 'Clear queue'}
              </Button>
            </div>
          </div>
          <ul className="upload-list">
            {queue.map((row) => (
              <li key={row.id}>
                {row.state === 'uploading' ? (
                  <LoaderCircle className="animate-spin" size={16} />
                ) : row.state === 'done' ? (
                  <Check size={16} color="var(--green)" />
                ) : row.state === 'failed' ? (
                  <X size={16} color="var(--red)" />
                ) : null}
                <span>{row.file.name}</span>
                {row.error && <span role="alert">{row.error}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
