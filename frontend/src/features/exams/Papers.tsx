'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { courseUrl } from '@/lib/navigation'
import { keepPaper, lastPaper } from '@/features/workspace/recent'
import { BookOpen, FileText, Lock, Sparkles } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { draftKey, hasDraft } from './draft'
import { useLang } from '@/lib/i18n'
import { useResource } from '@/hooks/useResource'
import { exam } from '@/lib/http/exam'
import { errorMessage } from '@/lib/http/client'
import type { ExamQuestion } from '@/lib/types'
import { Blank, Button, Loading, Notice } from '@/design/ui'
import { SpendDialog } from '@/features/credits/SpendDialog'
import { price, rates } from '@/features/credits/pricing'
import { usePaidJob } from '@/features/jobs/Provider'

type Paper = { id: number | string; title: string; count: number; locked: boolean; date: string }
export function Papers({
  courseId,
  mock,
  onOpen,
}: {
  courseId: string
  mock: boolean
  onOpen: (paper: { questions: ExamQuestion[]; draftKey: string }) => void
}) {
  const { lang } = useLang()
  const { user, role } = useAuth()
  const guest = role === 'guest'
  const keyFor = (id: Paper['id']) => draftKey(user?.id ?? '', courseId, id)
  const zh = lang === 'zh'
  const [pending, setPending] = useState<Paper | 'new' | null>(null)
  const [loading, setLoading] = useState<string | number>()
  const [error, setError] = useState('')
  const list = useResource<Paper[]>(guest && mock ? null : courseId + ':' + mock, async () => {
    if (mock) {
      const data = await exam.listMockSessions(courseId)
      return data.map((item, i) => ({
        id: item.session_id,
        title: String(data.length - i).padStart(2, '0'),
        locked: false,
        count: item.question_count,
        date: item.created_at,
      }))
    }
    const data = await exam.listPastExams(courseId)
    return data.map((item) => ({
      id: item.artifact_id,
      title: item.file_name,
      locked: !item.is_unlocked,
      count: item.question_count,
      date: item.created_at,
    }))
  })
  async function open(id: string | number) {
    if (loading !== undefined) return
    setLoading(id)
    setError('')
    try {
      const { questions } = await exam.getQuestions(
        courseId,
        typeof id === 'string' ? { mock_session_id: id } : { artifact_id: id },
      )
      if (!questions.length)
        throw new Error(zh ? '这份试卷暂时没有题目。' : 'This paper has no questions yet.')
      if (user) keepPaper(user.id, courseId, id)
      onOpen({ questions, draftKey: keyFor(id) })
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(undefined)
    }
  }
  const job = usePaidJob(
    { courseId, kind: 'exam_mock' },
    mock
      ? async (id) => {
          void list.refresh()
          await open(id)
        }
      : undefined,
  )
  const router = useRouter()
  const resume = useSearchParams().get('resume')
  const attempted = useRef(false)
  useEffect(() => {
    if (
      !resume ||
      !user ||
      !list.data ||
      list.loading ||
      loading !== undefined ||
      job.job ||
      attempted.current
    )
      return
    const id = lastPaper(user.id, courseId, mock ? 'mock' : 'past')
    const paper = list.data.find((p) => p.id === id && String(id) === resume && !p.locked)
    attempted.current = true
    // Consume a local resume link once. Never unlock, submit or regenerate on navigation.
    router.replace(courseUrl(courseId, 'quiz') + (mock ? '&mode=mock' : ''), { scroll: false })
    if (paper) void open(paper.id)
  }, [resume, user, list.data, list.loading, loading, job.job, courseId, mock, router])
  async function confirm() {
    if (pending === 'new') {
      await job.start()
      return
    }
    if (!pending || typeof pending.id !== 'number') return
    const receipt = await exam.unlockPastExam(courseId, pending.id)
    if (!receipt.ok) throw new Error(zh ? '未能解锁试卷。' : 'Unlock failed.')
    list.mutate((items) => items.map((item) => (item.id === pending.id ? { ...item, locked: false } : item)))
  }
  const generating = !!job.job
  if (guest && mock)
    return (
      <Blank
        icon={BookOpen}
        title={zh ? '注册后可生成模拟试卷' : 'Sign up to generate mock exams'}
        detail={zh ? '先用示例讲义试做 3 道双语题。' : 'Try three bilingual questions from the sample lab.'}
      >
        <Link className="btn primary" href={courseUrl(courseId, 'quiz') + '&mode=practice'} prefetch={false}>
          {zh ? '试做随堂练习' : 'Try the sample quiz'}
        </Link>
        <Link className="btn tinted" href="/register" prefetch={false}>
          {zh ? '注册账号' : 'Sign up'}
        </Link>
      </Blank>
    )
  return (
    <div className="stack">
      <div className="spread">
        <h2 className="section-title">
          {mock ? (zh ? '本课模拟卷' : 'Course mock papers') : zh ? '往年真题' : 'Past papers'}
        </h2>
        {mock ? (
          <Button
            busy={generating && !job.error}
            disabled={generating}
            className="primary"
            onClick={() => setPending('new')}
          >
            {!generating && <Sparkles size={16} />}
            {generating
              ? (job.label ?? (zh ? '正在出题' : 'Generating'))
              : (zh ? '生成模拟卷' : 'Generate paper') + ' · ' + price('gen_exam_mock', lang)}
          </Button>
        ) : (
          <p className="fine">
            {guest
              ? zh
                ? '注册选课后，可用积分解锁真题。'
                : 'Sign up and enroll to unlock past papers with credits.'
              : zh
                ? '每份试卷只需解锁一次。'
                : 'Unlock each paper once.'}
          </p>
        )}
      </div>
      {mock && job.job?.status === 'pending' && !job.error && (
        <Notice tone="info">
          {zh
            ? '试卷生成后会自动打开。离开此页后，可以回来继续查看进度。'
            : 'Your paper will open when ready. You can leave this page and check back later.'}
        </Notice>
      )}
      {mock && job.error && (
        <Notice>
          {job.error}{' '}
          {job.job && (
            <button type="button" className="action-link" onClick={job.resume}>
              {zh ? '继续检查' : 'Check again'}
            </button>
          )}
        </Notice>
      )}
      {list.error && (
        <Notice>
          {list.error}{' '}
          <button className="action-link" onClick={list.refresh}>
            {zh ? '重试' : 'Retry'}
          </button>
        </Notice>
      )}
      <Notice>{error}</Notice>
      {list.loading && !list.data ? (
        <Loading />
      ) : list.data?.length ? (
        <ul className="panel paper-list">
          {list.data.map((item) => (
            <li key={item.id}>
              <div className="paper-symbol">{mock ? <BookOpen size={22} /> : <FileText size={22} />}</div>
              <div>
                <h3>{mock ? (zh ? '模拟试卷 ' : 'Mock paper ') + item.title : item.title}</h3>
                <p className="fine">
                  {item.count} {zh ? '道题' : 'questions'} ·{' '}
                  {new Date(item.date).toLocaleDateString(zh ? 'zh-CN' : 'en-AU', { dateStyle: 'medium' })}
                </p>
              </div>
              {guest && item.locked ? (
                <Link className="btn tinted" href="/register" prefetch={false}>
                  <Lock size={15} />
                  {zh ? '注册账号' : 'Sign up'}
                </Link>
              ) : (
                <Button
                  className={item.locked ? '' : 'tinted'}
                  busy={loading === item.id}
                  disabled={loading !== undefined || (generating && mock)}
                  onClick={() => (item.locked ? setPending(item) : open(item.id))}
                >
                  {item.locked ? (
                    <>
                      <Lock size={15} />
                      {zh ? '解锁' : 'Unlock'} · {price('exam_past_unlock', lang)}
                    </>
                  ) : hasDraft(keyFor(item.id)) ? (
                    zh ? (
                      '继续作答'
                    ) : (
                      'Resume'
                    )
                  ) : zh ? (
                    '开始作答'
                  ) : (
                    'Start'
                  )}
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        !list.error && (
          <Blank
            icon={FileText}
            title={
              mock
                ? zh
                  ? '还没有模拟卷'
                  : 'No mock papers yet'
                : zh
                  ? '暂时没有真题'
                  : 'No past papers available'
            }
            detail={
              mock
                ? zh
                  ? '根据往年试卷的题型练习。'
                  : 'Practice with questions based on past papers.'
                : undefined
            }
          />
        )
      )}
      {pending && (
        <SpendDialog
          title={
            pending === 'new'
              ? zh
                ? '生成模拟卷'
                : 'Generate mock paper'
              : zh
                ? '解锁往年真题'
                : 'Unlock past paper'
          }
          cost={pending === 'new' ? rates.gen_exam_mock : rates.exam_past_unlock}
          detail={
            pending === 'new'
              ? zh
                ? '按课程真题生成一份新试卷，试卷可重复练习，交卷批改单独计费。'
                : 'A new paper based on exam materials. Grading is charged separately.'
              : pending.title
          }
          label={pending === 'new' ? (zh ? '确认生成' : 'Generate') : zh ? '确认解锁' : 'Unlock'}
          onConfirm={confirm}
          refresh={pending !== 'new'}
          onClose={() => setPending(null)}
        />
      )}
    </div>
  )
}
