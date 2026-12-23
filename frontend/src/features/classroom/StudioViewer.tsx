'use client'

import { useRouter } from 'next/navigation'
import { useResource } from '@/hooks/useResource'
import { nextReq } from '@/lib/http/client'
import { useLang } from '@/lib/i18n'
import { Blank, Button, Loading } from '@/design/ui'
import { Playback } from './Player'
import { studioLesson, type StudioData } from './studioLesson'
import './classroom.css'

export default function StudioViewer({ id }: { id: string }) {
  const router = useRouter()
  const zh = useLang().lang === 'zh'
  const close = () => router.push('/dashboard')
  const { data, error, loading, refresh } = useResource(id, async () => {
    const { classroom } = await nextReq<{ classroom: StudioData }>(
      '/api/classroom/' + encodeURIComponent(id) + '/classroom',
    )
    return studioLesson(classroom, id)
  })
  return (
    <div className="page">
      {loading ? (
        <Loading />
      ) : data ? (
        <Playback courseId={'studio:' + id} lesson={data} onClose={close} standalone />
      ) : (
        <Blank title={zh ? '暂时无法打开这堂课' : 'Lesson unavailable'} detail={error}>
          <Button onClick={close}>{zh ? '我的课程' : 'My courses'}</Button>
          <Button className="primary" onClick={refresh}>
            {zh ? '重试' : 'Retry'}
          </Button>
        </Blank>
      )}
    </div>
  )
}
