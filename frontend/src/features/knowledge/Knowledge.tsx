'use client'
import dynamic from 'next/dynamic'
import { useRouter, useSearchParams } from 'next/navigation'
import { Loading, PageHead, Segments } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { courseUrl } from '@/lib/navigation'
import { ContentGate } from './ContentGate'
import './knowledge.css'

const Reader = dynamic(() => import('./Reader'), { loading: () => <Loading /> })
const Outline = dynamic(() => import('./Outline'), { loading: () => <Loading /> })
export default function Knowledge({ courseId }: { courseId: string }) {
  const params = useSearchParams()
  const router = useRouter()
  const zh = useLang().lang === 'zh'
  const kind = params.get('mode') === 'outline' || params.get('view') === 'outline' ? 'outline' : 'summary'
  return (
    <>
      <PageHead title={zh ? '课程知识' : 'Course knowledge'}>
        <Segments
          label={zh ? '内容类型' : 'Content type'}
          value={kind}
          options={[
            ['summary', zh ? '知识总结' : 'Study guide'],
            ['outline', zh ? '复习大纲' : 'Outline'],
          ]}
          onChange={(value) =>
            router.replace(
              courseUrl(courseId, 'course-summary') + (value === 'outline' ? '&mode=outline' : ''),
              { scroll: false },
            )
          }
        />
      </PageHead>
      <ContentGate key={kind} kind={kind} courseId={courseId}>
        {(raw) =>
          kind === 'summary' ? (
            <Reader raw={raw} courseId={courseId} />
          ) : (
            <Outline raw={raw} courseId={courseId} />
          )
        }
      </ContentGate>
    </>
  )
}
