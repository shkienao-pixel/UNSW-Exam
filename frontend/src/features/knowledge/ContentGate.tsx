'use client'
import { useState, type ReactNode } from 'react'
import { BookOpen, LockKeyhole } from 'lucide-react'
import { useResource } from '@/hooks/useResource'
import { courseContent } from '@/lib/http/courses'
import { Blank, Button, Loading } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { SpendDialog } from '@/features/credits/SpendDialog'

type ContentKind = 'summary' | 'outline'
export function ContentGate({
  courseId,
  kind,
  children,
}: {
  courseId: string
  kind: ContentKind
  children: (raw: Record<string, unknown>) => ReactNode
}) {
  const zh = useLang().lang === 'zh'
  const id = courseId + ':' + kind
  const access = useResource(id, () => courseContent.status(courseId, kind))
  const published = access.data?.status === 'unlocked'
  const doc = useResource(published ? id : null, () => courseContent.get(courseId, kind))
  const [confirm, setConfirm] = useState(false)
  const label = kind === 'summary' ? (zh ? '知识总结' : 'Study guide') : zh ? '复习大纲' : 'Revision outline'
  if (access.loading || doc.loading) return <Loading />
  if (access.error || doc.error)
    return (
      <Blank title={zh ? '无法加载内容' : 'Unable to load content'} detail={access.error || doc.error}>
        <Button onClick={access.error ? access.refresh : doc.refresh}>{zh ? '重试' : 'Retry'}</Button>
      </Blank>
    )
  if (access.data?.status === 'not_published')
    return (
      <Blank
        icon={BookOpen}
        title={label + (zh ? '尚未发布' : ' not published yet')}
        detail={
          zh
            ? '课程管理员发布后，你就能在这里阅读。'
            : 'Check back once your course administrator publishes it.'
        }
      />
    )
  if (access.data?.status === 'locked') {
    const cost = access.data.credits_required
    return (
      <Blank
        icon={LockKeyhole}
        title={label}
        detail={zh ? '按课程一次解锁，可反复阅读。' : 'One unlock gives you ongoing access for this course.'}
      >
        <Button className="primary" onClick={() => setConfirm(true)} disabled={!Number.isFinite(cost)}>
          {zh ? '解锁' : 'Unlock'} · {cost} {zh ? '积分' : 'credits'}
        </Button>
        {confirm && (
          <SpendDialog
            title={(zh ? '解锁' : 'Unlock ') + label}
            cost={cost}
            onClose={() => setConfirm(false)}
            onConfirm={async () => {
              const result = await courseContent.unlock(courseId, kind)
              if (!result.ok) throw new Error(zh ? '未能解锁，请重试。' : 'Could not unlock. Try again.')
              access.mutate((prev) => ({ ...prev, status: 'unlocked' }))
            }}
          />
        )}
      </Blank>
    )
  }
  if (!doc.data?.content_json) return <Blank title={zh ? '暂无可阅读的内容' : 'No content available'} />
  return children(doc.data.content_json)
}
