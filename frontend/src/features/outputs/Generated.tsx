'use client'
import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { rates, price } from '@/features/credits/pricing'
import { SetPicker } from './SetPicker'
import { Layers, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { Blank, Button, Loading, Notice, PageHead } from '@/design/ui'
import { StudySources } from '@/features/sources/StudySources'
import { usePaidJob } from '@/features/jobs/Provider'
import { SpendDialog } from '@/features/credits/SpendDialog'
import { lastDeck } from '@/features/workspace/recent'
import { useAuth } from '@/lib/auth-context'
import { useLang } from '@/lib/i18n'
import { useWorkspace } from '@/features/workspace/Workspace'
import { useResource } from '@/hooks/useResource'
import { outputs } from '@/lib/http/generation'
import { courseUrl } from '@/lib/navigation'
import type { Output } from '@/lib/types'

type Kind = 'flashcards' | 'quiz'
export function Generated({
  courseId,
  kind,
  children,
  sample,
}: {
  courseId: string
  kind: Kind
  children: (output: Output) => ReactNode
  sample?: ReactNode
}) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const isDeck = kind === 'flashcards'
  const title = isDeck ? (zh ? '闪卡学习' : 'Flashcards') : zh ? '随堂练习' : 'Practice quiz'
  const { guest, balance } = useWorkspace()
  const [chosen, choose] = useState<number[] | null>(null)
  const [confirm, setConfirm] = useState(false)
  const { user } = useAuth()
  const [selected, setSelected] = useState<number | null>(() =>
    !guest && user && kind === 'flashcards' ? (lastDeck(user.id, courseId)?.output ?? null) : null,
  )
  const from = useSearchParams().get('from')
  const fromFile = from === 'resources' || from === 'library' || from === 'planner'
  const [incoming, setIncoming] = useState<number | null>(null)
  const history = useResource(guest && sample ? null : courseId + kind, () => outputs.list(courseId, kind))
  const { refresh } = history
  const items = history.data || []
  const current = items.find((item) => item.id === selected) ?? items[0]
  const actionKey = isDeck ? 'gen_flashcards' : 'gen_quiz'
  const cost = price(actionKey, lang)
  const needsCredits = balance !== null && balance < rates[actionKey]
  const generation = usePaidJob(
    { courseId, kind, options: chosen === null ? undefined : { artifact_ids: chosen } },
    (outputId) => {
      setIncoming(Number(outputId))
      setSelected(Number(outputId))
      void refresh()
    },
  )
  const job = generation.job
  const opening = incoming !== null && current?.id !== incoming
  const waiting = (fromFile && !!job && !generation.error) || opening
  const ready = incoming !== null && !opening
  useEffect(() => {
    if (!ready) return
    const id = window.setTimeout(() => setIncoming(null), 5000)
    return () => window.clearTimeout(id)
  }, [ready, incoming])
  const action = guest ? null : needsCredits && !job ? (
    <Link className="btn tinted" prefetch={false} href="/credits">
      {zh ? '充值积分' : 'Buy credits'}
    </Link>
  ) : (
    <Button
      busy={!!job && !generation.error}
      disabled={history.loading || !!job || opening}
      className="primary"
      onClick={() => {
        choose(null)
        setConfirm(true)
      }}
    >
      {!job && <Sparkles size={16} />}
      {job
        ? (generation.label ?? (zh ? '生成中' : 'Generating'))
        : (zh ? '生成新一组 · ' : 'New set · ') + cost}
    </Button>
  )
  return (
    <>
      <PageHead
        heading={isDeck ? 'h1' : 'h2'}
        title={title}
        detail={
          ready ? (
            <span role="status" className="generation-ready">
              {zh ? '新题已生成，可在下方开始练习。' : 'Your new set is ready below.'}
            </span>
          ) : isDeck ? (
            zh ? (
              '先用英文试答，再翻面看双语解析。'
            ) : (
              'Try in English, then flip for both languages.'
            )
          ) : zh ? (
            '选择答案后即可查看解析。'
          ) : (
            'Choose an answer for instant feedback.'
          )
        }
      >
        <div className="cluster">
          {!!items.length && !waiting && (
            <SetPicker
              current={current.id}
              items={items}
              select={(id) => {
                setIncoming(null)
                setSelected(id)
              }}
              deck={isDeck}
            />
          )}
          {action}
        </div>
      </PageHead>
      {confirm && (
        <SpendDialog
          cost={rates[actionKey]}
          refresh={false}
          title={zh ? '生成新一组？' : 'Generate a new set?'}
          detail={
            <>
              {zh
                ? '完成后扣除积分。已有记录会保留。'
                : 'Credits are charged on completion. Existing sets will be kept.'}
              <StudySources courseId={courseId} kind={kind} value={chosen} set={choose} />
            </>
          }
          disabled={chosen?.length === 0}
          onClose={() => setConfirm(false)}
          onConfirm={generation.start}
          label={zh ? '确认生成' : 'Generate'}
        />
      )}
      {generation.error && (
        <Notice>
          {generation.error}{' '}
          {job && (
            <button type="button" className="action-link" onClick={generation.resume}>
              {zh ? '继续检查' : 'Check again'}
            </button>
          )}
        </Notice>
      )}
      {history.error && (
        <Notice>
          {history.error}{' '}
          <button type="button" className="action-link" onClick={history.refresh}>
            {zh ? '重试' : 'Retry'}
          </button>
        </Notice>
      )}
      {opening && !history.loading && !history.error ? (
        <Notice tone="info">
          {zh
            ? '生成成功，新题组尚未载入。请刷新记录，无需再次生成。'
            : 'Your set is ready. Refresh the list to load it without generating again.'}{' '}
          <button type="button" className="action-link" onClick={refresh}>
            {zh ? '刷新记录' : 'Refresh'}
          </button>{' '}
          <button type="button" className="action-link" onClick={() => setIncoming(null)}>
            {zh ? '查看其他组' : 'View other sets'}
          </button>
        </Notice>
      ) : current && !waiting ? (
        <div key={current.id}>{children(current)}</div>
      ) : history.loading || (job && !generation.error) ? (
        <Loading
          text={
            job
              ? (generation.label ?? (zh ? '正在生成' : 'Generating')) +
                (zh ? '，可切换页面继续学习。' : '. You can keep studying on another page.')
              : undefined
          }
        />
      ) : history.error || generation.error ? null : guest && sample ? (
        sample
      ) : (
        <Blank
          icon={Layers}
          title={zh ? '还没有练习记录' : 'No practice sets yet'}
          detail={
            guest
              ? zh
                ? '请注册后使用课程资料生成。'
                : 'Sign up to generate from course materials.'
              : zh
                ? '用课程资料生成第一组练习。'
                : 'Generate your first set from course materials.'
          }
        >
          <Link href={guest ? '/register' : courseUrl(courseId, 'resources')} className="action-link">
            {guest ? (zh ? '注册账号' : 'Sign up') : zh ? '查看课程资料' : 'View materials'}
          </Link>
        </Blank>
      )}
    </>
  )
}
