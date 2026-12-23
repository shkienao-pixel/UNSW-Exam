'use client'
import Link from 'next/link'
import { useState } from 'react'
import { CheckCircle, CircleAlert, LoaderCircle, Minus, X } from 'lucide-react'
import { Confirm, Tool } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { courseUrl } from '@/lib/navigation'
import { useWorkspace } from '@/features/workspace/Workspace'
import type { Target } from '@/lib/http/jobs'
import { stageText } from './milestones'
import { useJobs } from './Provider'
import type { Job } from './queue'

function destination({ courseId, kind }: Target) {
  if (kind === 'exam_mock') return courseUrl(courseId, 'quiz') + '&mode=mock'
  return courseUrl(courseId, kind) + (kind === 'quiz' ? '&mode=practice' : '')
}

export function Progress() {
  const { queue, jobs } = useJobs()
  const { mine } = useWorkspace()
  const zh = useLang().lang === 'zh'
  const [collapsed, collapse] = useState(false)
  const [leave, ask] = useState<Job | null>(null)
  const label = {
    quiz: zh ? '随堂练习' : 'Practice quiz',
    flashcards: zh ? '闪卡学习' : 'Flashcards',
    exam_mock: zh ? '模拟卷' : 'Mock paper',
    classroom: zh ? '互动课堂' : 'Classroom',
  }
  const copy = {
    submitting: zh ? '正在提交' : 'Submitting',
    pending: zh ? '正在生成' : 'Generating',
    checking: zh ? '正在核对提交记录' : 'Checking submission',
    done: zh ? '生成完成，查看' : 'Ready, open',
    failed: zh ? '生成失败' : 'Failed',
    interrupted: zh ? '暂时无法确认进度' : 'Status unavailable',
  }
  const busy = jobs.every(
    (j) => j.status === 'pending' || j.status === 'checking' || j.status === 'submitting',
  )
  return (
    <div className="job-shelf" aria-live="polite">
      {jobs.length > 0 && collapsed && busy ? (
        <button className="btn primary job-peek" onClick={() => collapse(false)}>
          <LoaderCircle size={15} className="animate-spin" />
          {jobs.length}
          {zh ? ' 项任务' : ' active'}
        </button>
      ) : (
        jobs.map((job) => {
          const running = job.status === 'pending' || job.status === 'checking' || job.status === 'submitting'
          const Icon = running ? LoaderCircle : job.status === 'done' ? CheckCircle : CircleAlert
          const code = mine.find((course) => course.id === job.courseId)?.code
          return (
            <div key={job.requestId} className={'job-item ' + job.status}>
              <Icon size={19} className={running ? 'animate-spin' : ''} />
              <div>
                <Link prefetch={false} href={destination(job)}>
                  {code ? code + ' · ' : ''}
                  {label[job.kind]} · {stageText(job, zh) ?? copy[job.status]}
                </Link>
                {job.status === 'pending' && job.progress != null && (
                  <progress aria-label={label[job.kind]} className="meter" max={100} value={job.progress} />
                )}
                {job.status === 'failed' && <p className="fine">{job.error}</p>}
                {job.status === 'interrupted' && (
                  <p>
                    <button type="button" className="action-link" onClick={() => queue.resume(job)}>
                      {zh ? '重新查询' : 'Check status'}
                    </button>
                  </p>
                )}
              </div>
              {running ? (
                busy && (
                  <Tool label={zh ? '收起任务' : 'Minimise jobs'} onClick={() => collapse(true)}>
                    <Minus size={16} />
                  </Tool>
                )
              ) : (
                <Tool
                  label={zh ? '关闭任务提示' : 'Dismiss notification'}
                  onClick={() => (job.status === 'interrupted' ? ask(job) : queue.dismiss(job))}
                >
                  <X size={16} />
                </Tool>
              )}
            </div>
          )
        })
      )}
      {leave && (
        <Confirm
          title={zh ? '停止跟踪任务？' : 'Stop checking this job?'}
          detail={
            zh
              ? '这不会取消服务器上的任务。再次生成前，请先检查历史记录和积分明细。'
              : 'The task may still complete. Check your history and credits before starting again.'
          }
          label={zh ? '停止跟踪' : 'Stop checking'}
          onClose={() => ask(null)}
          onConfirm={() => {
            queue.dismiss(leave)
            ask(null)
          }}
        />
      )}
    </div>
  )
}
