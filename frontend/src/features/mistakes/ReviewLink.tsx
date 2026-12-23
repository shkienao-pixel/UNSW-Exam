'use client'
import { useEffect } from 'react'
import Link from 'next/link'
import { ChevronRight, Layers3, ListRestart } from 'lucide-react'
import { useResource } from '@/hooks/useResource'
import { useAuth } from '@/lib/auth-context'
import { useLang } from '@/lib/i18n'
import { subscribeFlashcardMistakesChanged } from '@/lib/ui-sync'
import { reviewCount } from '@/lib/http/review'
import { courseUrl } from '@/lib/navigation'

export function ReviewLink({ courseId, compact = false }: { courseId: string; compact?: boolean }) {
  const zh = useLang().lang === 'zh'
  const { role, user } = useAuth()
  const member = role !== 'guest' && user
  const { data, error, refresh } = useResource(member ? JSON.stringify([member.id, courseId]) : null, () =>
    reviewCount(courseId),
  )
  useEffect(() => {
    if (!member) return
    const unsubscribe = subscribeFlashcardMistakesChanged((event) => {
      if (event.courseId === courseId) void refresh()
    })
    const sync = () => void refresh()
    window.addEventListener('focus', sync)
    return () => {
      unsubscribe()
      window.removeEventListener('focus', sync)
    }
  }, [member, courseId, refresh])
  if (!member) return null
  const count = error ? undefined : data?.active
  const pending = typeof count === 'number' && count > 0
  if (compact && !pending) return null
  const label = pending
    ? zh
      ? '重练 ' + count + ' 道错题'
      : 'Review ' + count + (count === 1 ? ' mistake' : ' mistakes')
    : zh
      ? '查看错题本'
      : 'Mistakes'
  const mistakes = courseUrl(courseId, 'notes-and-mistakes')
  if (compact)
    return (
      <Link prefetch={false} href={mistakes + '&mode=review'} className="today-link">
        {label}
        <ChevronRight size={14} aria-hidden />
      </Link>
    )
  return (
    <div className="spread plan-shortcuts">
      <span className="fine">
        {pending
          ? zh
            ? '考前再练一轮'
            : 'Before the exam'
          : count === 0
            ? zh
              ? '暂无待复习的错题'
              : 'No mistakes to revisit'
            : zh
              ? '考前复习'
              : 'Revision'}
      </span>
      <div className="cluster">
        <Link href={courseUrl(courseId, 'flashcards')} prefetch={false} className="btn small tinted">
          <Layers3 size={15} />
          {zh ? '练闪卡' : 'Flashcards'}
        </Link>
        <Link
          href={mistakes + (pending ? '&mode=review' : '')}
          prefetch={false}
          className={pending ? 'btn primary small' : 'btn small'}
        >
          <ListRestart size={15} />
          {label}
        </Link>
      </div>
    </div>
  )
}
