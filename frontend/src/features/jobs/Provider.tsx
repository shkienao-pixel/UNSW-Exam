'use client'

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useAuth } from '@/lib/auth-context'
import { useWorkspace } from '@/features/workspace/Workspace'
import { useLang } from '@/lib/i18n'
import type { StartRequest } from '@/lib/http/jobs'
import { stageText } from './milestones'
import { active, JobQueue, matches } from './queue'

const Context = createContext<JobQueue | null>(null)
export function GenerationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const { wallet, guest } = useWorkspace()
  // The workspace is keyed by authenticated user. No queue survives an account change.
  const [queue] = useState(() => new JobQueue(guest ? null : (user?.id ?? null), wallet.refresh))
  useEffect(queue.connect, [queue])
  return <Context.Provider value={queue}>{children}</Context.Provider>
}

export function useJobs() {
  const queue = useContext(Context)
  if (!queue) throw new Error('Missing GenerationProvider')
  const jobs = useSyncExternalStore(queue.subscribe, queue.snapshot, queue.snapshot)
  return { queue, jobs }
}

export function usePaidJob(input: StartRequest, complete?: (id: string) => void) {
  const { queue, jobs } = useJobs()
  const zh = useLang().lang === 'zh'
  const { kind, courseId } = input
  const item = jobs.find((entry) => matches(entry, input))
  const seen = useRef('')
  useEffect(() => queue.adopt({ kind, courseId }), [kind, courseId, queue])
  useEffect(() => {
    if (!complete || item?.status !== 'done' || seen.current === item.requestId) return
    seen.current = item.requestId
    complete(item.result)
    // An open result view takes over feedback. Keep the global shelf for work done elsewhere.
    queue.dismiss(item)
  }, [item, complete, queue])

  const interrupted = item?.status === 'interrupted'
  const label =
    item?.status === 'submitting'
      ? zh
        ? '正在提交'
        : 'Submitting'
      : item?.status === 'checking'
        ? zh
          ? '核对提交记录'
          : 'Checking submission'
        : interrupted
          ? zh
            ? '进度待确认'
            : 'Status unavailable'
          : stageText(item, zh)
  return {
    label,
    job: item && active(item) ? item : null,
    error: interrupted
      ? zh
        ? '暂时查不到任务进度，请继续检查或查看历史记录。'
        : 'Status unavailable. Check again or review your history.'
      : item?.status === 'failed'
        ? item.error || (zh ? '生成失败' : 'Generation failed')
        : '',
    progress: item?.status === 'pending' ? item.progress : undefined,
    message: item?.status === 'pending' ? item.message : undefined,
    start: () => queue.start(input),
    resume: () => {
      if (item) queue.resume(item)
    },
  }
}
