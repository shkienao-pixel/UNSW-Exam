'use client'
import { useState } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { useLang } from '@/lib/i18n'
import type { ExamQuestion } from '@/lib/types'
import { courseUrl } from '@/lib/navigation'
import { PageHead, Segments, Loading } from '@/design/ui'
import { Papers } from './Papers'
import Attempt from './Attempt'
import './exams.css'

const Practice = dynamic(() => import('./Practice'), { loading: () => <Loading /> })

export default function Exams({ courseId }: { courseId: string }) {
  const zh = useLang().lang === 'zh'
  const [opened, setOpened] = useState<{ questions: ExamQuestion[]; draftKey: string } | null>(null)
  const mode = useSearchParams().get('mode')
  const router = useRouter()
  const selected = mode === 'practice' || mode === 'mock' ? mode : 'past'
  if (opened)
    return <Attempt key={opened.draftKey} courseId={courseId} {...opened} onClose={() => setOpened(null)} />
  return (
    <>
      <PageHead title={zh ? '真题与模拟考' : 'Exams'}>
        <Segments
          label={zh ? '练习方式' : 'Practice mode'}
          value={selected}
          options={[
            ['past', zh ? '真题' : 'Past papers'],
            ['mock', zh ? '模拟试卷' : 'Mock exams'],
            ['practice', zh ? '随堂练习' : 'Practice'],
          ]}
          onChange={(key) =>
            router.replace(courseUrl(courseId, 'quiz') + (key === 'past' ? '' : '&mode=' + key), {
              scroll: false,
            })
          }
        />
      </PageHead>
      {selected === 'practice' ? (
        <Practice courseId={courseId} />
      ) : (
        <Papers courseId={courseId} mock={selected === 'mock'} onOpen={setOpened} />
      )}
    </>
  )
}
