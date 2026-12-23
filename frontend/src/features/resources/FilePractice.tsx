'use client'

import { useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { FileText } from 'lucide-react'
import { Notice, Segments } from '@/design/ui'
import { rates } from '@/features/credits/pricing'
import { SpendDialog } from '@/features/credits/SpendDialog'
import { usePaidJob } from '@/features/jobs/Provider'
import { useLang } from '@/lib/i18n'
import { validWeek } from '@/lib/studyWeek'
import { courseUrl } from '@/lib/navigation'
import type { Artifact } from '@/lib/types'
import './file-practice.css'

export function FilePractice({
  file,
  close,
  done,
}: {
  file: Pick<Artifact, 'id' | 'course_id' | 'file_name'>
  close: () => void
  done: () => void
}) {
  const zh = useLang().lang === 'zh'
  const router = useRouter()
  const params = useSearchParams()
  const week = validWeek(params.get('week'))
  const origin =
    usePathname() === '/library' || params.get('from') === 'library'
      ? 'library'
      : params.get('from') === 'planner'
        ? 'planner'
        : 'resources'
  const suffix = '&from=' + origin + (origin === 'resources' && week ? '&week=' + week : '')
  const [kind, change] = useState<'quiz' | 'flashcards'>('quiz')
  const courseId = file.course_id
  const job = usePaidJob({ courseId, kind, options: { artifact_ids: [file.id] } })
  return (
    <SpendDialog
      key={kind}
      title={zh ? '用这份资料出题' : 'Practise from this file'}
      detail={
        <div className="stack file-practice">
          <div className="file-selection">
            <FileText aria-hidden size={19} />
            {file.file_name}
          </div>
          <Segments
            value={kind}
            onChange={change}
            label={zh ? '题型' : 'Activity'}
            options={[
              ['quiz', zh ? '随堂练习' : 'Practice quiz'],
              ['flashcards', zh ? '闪卡' : 'Flashcards'],
            ]}
          />
          <p className="fine">
            {zh
              ? '只用这份资料生成新题，生成成功后扣费。已有题组会保留。'
              : 'Uses only this file. Credits are charged on success. Your existing sets are kept.'}
          </p>
          {!!job.job && (
            <Notice tone="info">
              {zh ? '本课已有同类任务，请先查看进度。' : 'A set is already in progress for this course.'}
            </Notice>
          )}
        </div>
      }
      refresh={false}
      cost={kind === 'quiz' ? rates.gen_quiz : rates.gen_flashcards}
      disabled={!!job.job}
      onClose={close}
      label={zh ? '确认生成' : 'Generate'}
      onConfirm={async () => {
        await job.start()
        done()
        router.push(courseUrl(courseId, kind) + (kind === 'quiz' ? '&mode=practice' : '') + suffix)
      }}
    />
  )
}
