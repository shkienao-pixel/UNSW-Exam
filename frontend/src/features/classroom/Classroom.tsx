'use client'
import { useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import {
  ChevronRight,
  CircleCheck,
  Circle,
  FileText,
  MonitorPlay,
  Presentation,
  Sparkles,
} from 'lucide-react'
import { usePaidJob } from '@/features/jobs/Provider'
import { useResource } from '@/hooks/useResource'
import { classroom } from '@/lib/http/classroom'
import { artifacts } from '@/lib/http/courses'
import { useWorkspace } from '@/features/workspace/Workspace'
import { useLang } from '@/lib/i18n'
import { courseUrl } from '@/lib/navigation'
import { Blank, Button, Loading, Notice, PageHead } from '@/design/ui'
import { SpendDialog } from '@/features/credits/SpendDialog'
import { price, rates } from '@/features/credits/pricing'
import './classroom.css'

const ClassroomPlayer = dynamic(() => import('./Player'), { loading: () => <Loading /> })

function Studio({ courseId }: { courseId: string }) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const [selection, select] = useState<number[]>([])
  const [current, play] = useState<string | null>(null)
  const [confirm, show] = useState(false)
  const history = useResource(courseId, () => classroom.list(courseId))
  const files = useResource(courseId, () => artifacts.list(courseId))
  const available = files.data?.filter((file) => file.status === 'approved' && file.file_type === 'pdf') ?? []
  const ids = selection.filter((id) => available.some((file) => file.id === id))
  const job = usePaidJob({ kind: 'classroom', courseId, ids }, (id) => {
    play((previous) => previous ?? id)
    void history.refresh()
  })
  if (current) return <ClassroomPlayer courseId={courseId} id={current} onClose={() => play(null)} />
  return (
    <>
      <PageHead
        title={zh ? '互动课堂' : 'Classroom'}
        detail={zh ? '选择课程 PDF，生成分节讲解与阶段测验。' : 'Turn course PDFs into lessons and quizzes.'}
      />
      <div className="classroom-grid">
        <div className="stack">
          {job.error && (
            <Notice>
              {job.error}{' '}
              {job.job && (
                <button className="action-link" onClick={job.resume}>
                  {zh ? '重新连接' : 'Reconnect'}
                </button>
              )}
            </Notice>
          )}
          {job.job ? (
            <section className="stack panel inset">
              <h2 className="cluster section-title">
                <Presentation size={22} />
                {job.label ?? (zh ? '正在生成课堂' : 'Preparing lesson')}
              </h2>
              {!job.error && (
                <>
                  <progress
                    className="meter"
                    value={job.progress}
                    max={100}
                    aria-label={zh ? '生成进度' : 'Generation progress'}
                  />
                  <p className="spread fine" role="status">
                    {job.message ?? (zh ? '正在连接任务…' : 'Connecting…')}
                    <span>{job.progress != null ? job.progress + '%' : ''}</span>
                  </p>
                </>
              )}
              <p className="muted">
                {zh
                  ? '你可以先学习其他内容，回到这里继续查看进度。'
                  : 'You can leave this page and return to check progress.'}
              </p>
            </section>
          ) : files.loading ? (
            <Loading />
          ) : files.error ? (
            <Blank title={zh ? '无法加载课程资料' : 'Could not load files'} detail={files.error}>
              <Button onClick={files.refresh}>{zh ? '重试' : 'Retry'}</Button>
            </Blank>
          ) : available.length ? (
            <section className="panel inset stack">
              <header className="spread">
                <h2 className="section-title">{zh ? '课程资料' : 'Course files'}</h2>
                <span className="fine">
                  {zh ? '已选 ' : 'Selected '}
                  {ids.length} / {available.length}
                </span>
              </header>
              <div className="lesson-files">
                {available.map((file) => {
                  const picked = ids.includes(file.id)
                  return (
                    <button
                      type="button"
                      key={file.id}
                      className="lesson-file"
                      role="checkbox"
                      aria-checked={picked}
                      onClick={() => select(picked ? ids.filter((id) => id !== file.id) : [...ids, file.id])}
                    >
                      <FileText size={18} />
                      <span>{file.file_name}</span>
                      {picked ? <CircleCheck size={21} /> : <Circle size={21} />}
                    </button>
                  )
                })}
              </div>
              <Button className="primary full" disabled={!ids.length} onClick={() => show(true)}>
                <Sparkles size={16} />
                {zh ? '生成课堂' : 'Create lesson'} · {price('gen_classroom', lang)}
              </Button>
            </section>
          ) : (
            <Blank
              icon={FileText}
              title={zh ? '没有可用的 PDF' : 'No PDFs available'}
              detail={zh ? '上传的 PDF 通过审核后即可使用。' : 'Upload a PDF and wait for approval.'}
            >
              <Link className="btn tinted" href={courseUrl(courseId, 'resources')}>
                {zh ? '课程资料' : 'Course files'}
              </Link>
            </Blank>
          )}
        </div>
        <section className="panel inset stack">
          <h2 className="section-title">{zh ? '我的课堂' : 'My lessons'}</h2>
          {history.error && (
            <Notice>
              {history.error}{' '}
              <button className="action-link" onClick={history.refresh}>
                {zh ? '重试' : 'Retry'}
              </button>
            </Notice>
          )}
          {history.loading ? (
            <Loading />
          ) : history.data?.length ? (
            <ul>
              {history.data.map((item) => (
                <li key={item.id}>
                  <button type="button" className="lesson-history" onClick={() => play(item.id)}>
                    <MonitorPlay size={19} />
                    <span>
                      {item.title}
                      <time className="fine" dateTime={item.created_at}>
                        {new Date(item.created_at).toLocaleDateString(zh ? 'zh-CN' : 'en-AU')}
                      </time>
                    </span>
                    <ChevronRight size={17} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            !history.error && (
              <p className="muted">{zh ? '生成的课堂会出现在这里。' : 'Your lessons will appear here.'}</p>
            )
          )}
        </section>
      </div>
      {confirm && (
        <SpendDialog
          title={zh ? '生成互动课堂？' : 'Generate lesson?'}
          detail={
            zh
              ? '将使用已选的 ' + ids.length + ' 份 PDF，已有课堂会保留。'
              : 'Create a lesson from ' + ids.length + ' PDFs. Your previous lessons will be kept.'
          }
          cost={rates.gen_classroom}
          label={zh ? '确认生成' : 'Generate'}
          onClose={() => show(false)}
          onConfirm={job.start}
        />
      )}
    </>
  )
}

export default function Classroom({ courseId }: { courseId: string }) {
  const { guest } = useWorkspace()
  const zh = useLang().lang === 'zh'
  return guest ? (
    <Blank icon={MonitorPlay} title={zh ? '注册后可生成专属课堂' : 'Sign up to create lessons'}>
      <Link className="btn primary" href="/register">
        {zh ? '注册账号' : 'Sign up'}
      </Link>
    </Blank>
  ) : (
    <Studio courseId={courseId} />
  )
}
