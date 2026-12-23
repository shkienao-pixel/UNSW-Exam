import { AnswerPair } from '@/features/bilingual/AnswerPair'
import { TranslationStore } from '@/features/bilingual/translator'
import { TranslationContext } from '@/features/bilingual/useAnswer'
import { validateTranslations } from '@/lib/http/generation'
import { useMemo, useEffect, useState } from 'react'
import { Trash2, ExternalLink } from 'lucide-react'
import { Dialog, Tool, Notice } from '@/design/ui'
import { useResource } from '@/hooks/useResource'
import { fileUrl } from '@/features/resources/files'
import { Action, Results, useAdmin, Refresh } from './shared'
import { idPart, type Material } from './api'
interface Question {
  id: number | string
  question_index: number
  question_type: string
  question_text: string
  options?: string[] | Record<string, string>
  correct_answer?: string
  has_visual: boolean
  page_image_url?: string
}
export function Questions({ file, onClose }: { file: Material; onClose: () => void }) {
  const { zh, client } = useAdmin()
  const translations = useMemo(
    () =>
      new TranslationStore(async (_, texts, target, signal) =>
        validateTranslations(await client.translate(texts, target, signal), texts),
      ),
    [client],
  )
  const path = '/admin/artifacts/' + file.id + '/questions'
  const questions = useResource(path, () => client.get<Question[]>(path))
  const [target, open] = useState<Question | null>(null)
  return (
    <Dialog title={zh ? '已提取的试题' : 'Extracted questions'} onClose={onClose} width={780}>
      <div className="stack">
        <div className="spread">
          <b className="admin-text">{file.file_name}</b>
          <Refresh run={questions.refresh} busy={questions.loading} />
        </div>
        <Results state={questions} empty={!questions.data?.length}>
          <ol className="admin-panel">
            {questions.data?.map((q) => (
              <li key={q.id} className="stack">
                <div className="spread">
                  <code className="admin-code">
                    Q{q.question_index} · {q.question_type}
                  </code>
                  <Tool
                    className="danger"
                    label={zh ? '删除此题' : 'Delete question'}
                    onClick={() => open(q)}
                  >
                    <Trash2 size={16} />
                  </Tool>
                </div>
                <p className="admin-text">{q.question_text}</p>
                {q.options && typeof q.options === 'object' && (
                  <ol>
                    {Object.entries(q.options).map(([key, text]) => (
                      <li key={key}>
                        {Array.isArray(q.options) ? String.fromCharCode(65 + Number(key)) : key}.{' '}
                        {String(text)}
                      </li>
                    ))}
                  </ol>
                )}
                {q.correct_answer && (
                  <div className="muted">
                    {zh ? '参考答案 ' : 'Answer '}
                    <TranslationContext.Provider value={translations}>
                      <AnswerPair courseId={'admin:' + file.id} text={String(q.correct_answer)} />
                    </TranslationContext.Provider>
                  </div>
                )}
                {fileUrl(q.page_image_url) && (
                  <a
                    className="action-link"
                    href={fileUrl(q.page_image_url)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {zh ? '查看原图' : 'View page'} <ExternalLink size={14} />
                  </a>
                )}
              </li>
            ))}
          </ol>
        </Results>
      </div>
      {target && (
        <Action
          title={zh ? '删除此题？' : 'Delete this question?'}
          onClose={() => open(null)}
          label={zh ? '确认删除' : 'Delete'}
          danger
          commit={async () => {
            await client.remove('/admin/questions/' + idPart(target.id))
            questions.mutate((list) => list.filter((q) => q.id !== target.id))
          }}
        >
          <p className="admin-text">{target.question_text}</p>
        </Action>
      )}
    </Dialog>
  )
}
interface Progress {
  total: number
  done: number
  failed: number
  extracting: number
}
export function Extraction({ prefix, refresh }: { prefix: string; refresh: () => void }) {
  const { client, zh } = useAdmin()
  const status = useResource(prefix, () => client.get<Progress>(prefix + '/extraction-status'))
  const { refresh: check, loading, error, data } = status
  const [attempts, count] = useState(0)
  const waiting = data && data.total > data.done + data.failed
  useEffect(() => {
    if (loading || error || !waiting || attempts >= 120) return
    const timer = setTimeout(() => {
      count((n) => n + 1)
      void check()
    }, 5000)
    return () => clearTimeout(timer)
  }, [check, loading, error, waiting, attempts])
  useEffect(() => {
    if (data) refresh()
  }, [data, refresh])
  return (
    <>
      <div className="spread panel inset">
        <div>
          <h2 className="admin-section-title">{zh ? '试题提取进度' : 'Question extraction'}</h2>
          {data && (
            <p className="fine mt-2">
              {data.done} / {data.total} {zh ? '份完成' : 'papers ready'} · {data.extracting}{' '}
              {zh ? '份处理中' : 'processing'} · {data.failed} {zh ? '份失败' : 'failed'}
            </p>
          )}
        </div>
        <Refresh
          run={() => {
            count(0)
            void check()
          }}
          busy={loading}
        />
      </div>
      <Notice>{error}</Notice>
      {waiting && attempts >= 120 && (
        <Notice tone="info">
          {zh ? '已暂停自动刷新，可手动查询进度。' : 'Auto-refresh paused. Check again to update progress.'}
        </Notice>
      )}
    </>
  )
}
