import type { Job } from './queue'

// These are worker milestones. Never infer a completed step from elapsed time.
const steps: Record<number, [string, string]> = {
  8: ['读取课程资料', 'Reading materials'],
  25: ['编写题目', 'Writing questions'],
  60: ['独立验算', 'Solving independently'],
  75: ['核对双语解析', 'Checking explanations'],
  85: ['重新验题', 'Rechecking changes'],
  95: ['保存题组', 'Saving set'],
}

export function stageText(job: Job | undefined, zh: boolean) {
  if (!job || job.kind === 'classroom' || job.status !== 'pending' || !job.progress) return
  return steps[job.progress]?.[zh ? 0 : 1]
}
