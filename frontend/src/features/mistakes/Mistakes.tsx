'use client'
import { useState, useEffect } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { BookMarked, Check, ChevronDown, Play, RotateCcw, Trash2 } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { Blank, Button, Confirm, Loading, Notice, PageHead, Segments, Tool } from '@/design/ui'
import { useWorkspace } from '@/features/workspace/Workspace'
import {
  active,
  origins,
  prompt,
  rowId,
  type SourceFilter,
  sourceNames,
  originOf,
  type Mistake,
  type Status,
} from './model'
import { courseUrl } from '@/lib/navigation'
import { useMistakes } from './useMistakes'
import { Explanation, Retry } from './Retry'
import '@/features/exams/exams.css'
import './mistakes.css'

function Records({ courseId }: { courseId?: string }) {
  const zh = useLang().lang === 'zh'
  const { visible } = useWorkspace()
  const store = useMistakes(courseId)
  const router = useRouter()
  const mode = useSearchParams().get('mode')
  const [origin, setOrigin] = useState<SourceFilter>('combined')
  const [filter, setFilter] = useState<Status>('active')
  const [remove, setRemove] = useState<Mistake | null>(null)
  const [queue, start] = useState<Mistake[] | null>(null)
  const [expanded, expand] = useState('')
  const labels = sourceNames(zh)
  const filters: SourceFilter[] = ['combined', ...origins]
  const { cards, papers } = store
  const combined = {
    loading: (!cards.data && cards.loading) || (!papers.data && papers.loading),
    error: cards.error || papers.error,
    refresh: () => {
      void cards.refresh()
      void papers.refresh()
    },
  }
  const resource =
    origin === 'combined' ? combined : origin === 'flashcard' || origin === 'practice' ? cards : papers
  const all = store.groups[origin]
  const pending = active(all)
  const rows = all.filter((m) => filter === 'all' || m.mistake_status === filter)
  const count = active(store.groups.combined).length
  const ready = !!courseId && mode === 'review' && !combined.loading && !combined.error
  useEffect(() => {
    if (!ready || !courseId) return
    const batch = active(store.groups.combined)
    if (batch.length) start((previous) => previous ?? batch)
    // Consume this explicit shortcut once. Reloading the list must not start a second round.
    router.replace(courseUrl(courseId, 'notes-and-mistakes'), { scroll: false })
  }, [ready, courseId, router, cards.data, papers.data])
  if (queue)
    return (
      <Retry
        queue={queue}
        courseId={courseId}
        store={store}
        exit={() => {
          start(null)
          store.clear()
        }}
      />
    )
  return (
    <>
      <PageHead
        title={zh ? '错题本' : 'Mistakes'}
        detail={
          (courseId ? '' : zh ? '全部课程 · ' : 'All courses · ') +
          (combined.error || combined.loading
            ? zh
              ? '同步学习记录'
              : 'Study records'
            : zh
              ? count + ' 题待复习'
              : count + ' to review')
        }
      >
        <div className="mistake-sources">
          <Segments<SourceFilter>
            label={zh ? '题目来源' : 'Source'}
            options={filters.map((key) => [
              key,
              <>
                <span>{labels[key]}</span>
                <span>
                  {(key === 'combined'
                    ? combined
                    : key === 'practice' || key === 'flashcard'
                      ? cards
                      : papers
                  ).error
                    ? '–'
                    : active(store.groups[key]).length}
                </span>
              </>,
            ])}
            value={origin}
            onChange={(v) => {
              setOrigin(v)
              setFilter('active')
              expand('')
              store.clear()
            }}
          />
        </div>
      </PageHead>
      {resource.loading && !all.length ? (
        <Loading />
      ) : resource.error ? (
        <Blank title={zh ? '错题加载失败' : 'Failed to load mistakes'} detail={resource.error}>
          <Button onClick={resource.refresh}>{zh ? '重试' : 'Retry'}</Button>
        </Blank>
      ) : !all.length ? (
        <Blank
          icon={BookMarked}
          title={
            zh ? '还没有' + (origin === 'combined' ? '' : labels[origin]) + '错题' : 'No mistakes here yet'
          }
          detail={zh ? '练习中答错的题会收在这里。' : 'Missed questions will appear here.'}
        />
      ) : (
        <div className="stack">
          <div className="spread">
            <Segments<Status>
              label={zh ? '掌握情况' : 'Status'}
              value={filter}
              options={[
                ['active', (zh ? '待复习 ' : 'Review ') + pending.length],
                ['mastered', (zh ? '已掌握 ' : 'Mastered ') + (all.length - pending.length)],
                ['all', (zh ? '全部 ' : 'All ') + all.length],
              ]}
              onChange={setFilter}
            />
            {!!pending.length && (
              <Button
                className="primary small"
                disabled={store.busy}
                onClick={() => {
                  store.clear()
                  start(pending)
                }}
              >
                <Play size={14} />
                {zh ? '重练错题' : 'Practise'}
              </Button>
            )}
          </div>
          {!remove && <Notice>{store.error}</Notice>}
          {!rows.length ? (
            filter === 'active' ? (
              <Blank
                title={
                  count
                    ? zh
                      ? '这类错题已经复习完了'
                      : 'This source is clear'
                    : zh
                      ? '本轮错题已全部掌握'
                      : 'All caught up'
                }
                icon={Check}
              >
                {count ? (
                  <Button onClick={() => setOrigin('combined')} className="primary">
                    {zh ? '查看剩余 ' + count + ' 题' : 'See remaining ' + count}
                  </Button>
                ) : (
                  courseId && (
                    <Link className="btn tinted" href={courseUrl(courseId, 'planner')}>
                      {zh ? '查看复习计划' : 'Study plan'}
                    </Link>
                  )
                )}
              </Blank>
            ) : (
              <Blank title={zh ? '这一栏暂时没有题目' : 'Nothing in this filter'} />
            )
          ) : (
            <div className="panel mistakes-list">
              {rows.map((row) => {
                const id = rowId(row)
                const mastered = row.mistake_status === 'mastered'
                const open = expanded === id
                const code = visible.find((c) => c.id === row.course_id)?.code
                return (
                  <article key={id}>
                    <button
                      type="button"
                      aria-expanded={open}
                      className="mistake-label"
                      onClick={() => expand(open ? '' : id)}
                    >
                      <span>
                        <span className="cluster fine">
                          <span className={'pill ' + (mastered ? 'green' : '')}>
                            {mastered ? (zh ? '已掌握' : 'Mastered') : zh ? '待复习' : 'To review'}
                          </span>
                          {origin === 'combined' && <span>{labels[originOf(row)]}</span>}
                          {!courseId && code}{' '}
                          {Number.isFinite(Date.parse(row.created_at)) &&
                            new Date(row.created_at).toLocaleDateString(zh ? 'zh-CN' : 'en-AU')}
                        </span>
                        <strong>{prompt(row)}</strong>
                      </span>
                      <ChevronDown size={18} />
                    </button>
                    {open && (
                      <div className="mistake-detail stack">
                        {'card_back' in row && <h3 className="retry-prompt">{prompt(row)}</h3>}
                        <Explanation row={row} />
                        <div className="spread">
                          <Tool
                            label={zh ? '移出错题本' : 'Remove mistake'}
                            disabled={store.busy}
                            onClick={() => {
                              store.clear()
                              setRemove(row)
                            }}
                          >
                            <Trash2 size={17} />
                          </Tool>
                          {!mastered ? (
                            <Button
                              className="small tinted"
                              disabled={store.busy}
                              onClick={() => void store.change(row, 'mastered')}
                            >
                              <Check size={15} />
                              {zh ? '标为已掌握' : 'Mark as mastered'}
                            </Button>
                          ) : (
                            'card_front' in row && (
                              <Button
                                className="small"
                                disabled={store.busy}
                                onClick={() => void store.change(row, 'active')}
                              >
                                <RotateCcw size={15} />
                                {zh ? '重新复习' : 'Move to review'}
                              </Button>
                            )
                          )}
                        </div>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}
      {remove && (
        <Confirm
          danger
          title={zh ? '移出错题本？' : 'Remove this mistake?'}
          detail={prompt(remove)}
          error={store.error}
          busy={store.busy}
          label={zh ? '移出' : 'Remove'}
          onClose={() => {
            setRemove(null)
            store.clear()
          }}
          onConfirm={async () => {
            if (await store.change(remove, 'remove')) setRemove(null)
          }}
        />
      )}
    </>
  )
}

export default function Mistakes({ courseId }: { courseId?: string }) {
  const { guest } = useWorkspace()
  const zh = useLang().lang === 'zh'
  if (guest)
    return (
      <Blank icon={BookMarked} title={zh ? '注册后可保留错题记录' : 'Sign up to save mistakes'}>
        <Link href="/register" className="btn primary">
          {zh ? '注册账号' : 'Sign up'}
        </Link>
      </Blank>
    )
  return <Records courseId={courseId} />
}
