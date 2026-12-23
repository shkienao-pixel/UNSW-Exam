'use client'

import dynamic from 'next/dynamic'
import { useRef, useState } from 'react'
import { Check, ExternalLink, ListChecks, MessageCircleQuestion, NotebookPen } from 'lucide-react'
import { Button, Dialog, Loading, Segments } from '@/design/ui'
import type { FinishNotes } from '@/features/notes/Notebook'
import { useDock } from '@/features/windows/Dock'
import { useLang } from '@/lib/i18n'
import type { Artifact } from '@/lib/types'
import { materialLink } from './files'
import { PdfReader } from './PdfReader'
import './reader.css'

const Notebook = dynamic(() => import('@/features/notes/Notebook'), {
  ssr: false,
  loading: () => <Loading />,
})
type Pane = 'read' | 'notes'
interface Props {
  material: Artifact
  url: string
  ready: boolean
  onClose: () => void
  makeSet: () => void
}

export function FileReaderView({ material, url, ready, onClose, makeSet }: Props) {
  const zh = useLang().lang === 'zh'
  const { ask, note } = useDock()
  const [pane, show] = useState<Pane | null>(null)
  const finish = useRef<FinishNotes | null>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const pdf = material.file_type === 'pdf'
  const courseId = material.course_id
  function leave(after: () => void) {
    if (finish.current) void finish.current(after)
    else after()
  }
  function hideNotes() {
    show(null)
    toggle.current?.focus({ preventScroll: true })
  }
  const askLabel = ask.responding
    ? zh
      ? '正在回答…'
      : 'Answering…'
    : zh
      ? '问这份资料'
      : 'Ask about this file'
  return (
    <Dialog
      width={pane ? 1360 : pdf ? 1060 : 520}
      title={material.file_name}
      onClose={() => leave(onClose)}
      className={pane ? 'pdf-dialog annotating' : 'pdf-dialog'}
    >
      {pane && (
        <Segments<Pane>
          label={zh ? '阅读与笔记' : 'Reading and notes'}
          value={pane}
          onChange={show}
          options={[
            ['read', zh ? '阅读资料' : 'Read file'],
            ['notes', zh ? '课程笔记' : 'Course notes'],
          ]}
        />
      )}
      {pdf ? (
        <div className="reading-space" data-pane={pane}>
          <PdfReader url={url} material={material} />
          {pane && (
            <Notebook
              key={courseId}
              reading={{ courseId, finish, close: hideNotes, reveal: () => show('notes') }}
            />
          )}
        </div>
      ) : (
        <p className="fine">
          {zh
            ? '在新窗口查看原文件，或留在这里提问和练习。'
            : 'Open the original in a new tab, or stay here to ask a question or practise.'}
        </p>
      )}
      <div className="file-tools">
        <a
          href={materialLink(material) || url}
          rel="noopener noreferrer"
          target="_blank"
          className="action-link"
        >
          {zh ? '在新窗口打开' : 'Open in new tab'}
          <ExternalLink size={15} />
        </a>
        {(ready || pane) && (
          <div className="file-study">
            {pdf && (!note || pane) && (
              <Button
                ref={toggle}
                className={pane ? 'primary small' : 'small tinted'}
                aria-expanded={!!pane}
                onClick={() => (pane ? leave(hideNotes) : show('notes'))}
              >
                {pane ? <Check size={16} /> : <NotebookPen size={16} />}
                {pane ? (zh ? '收起笔记' : 'Close notes') : zh ? '记笔记' : 'Take notes'}
              </Button>
            )}
            {!pane && (
              <>
                <Button className="small tinted" onClick={makeSet}>
                  <ListChecks size={16} />
                  {zh ? '用它出题' : 'Make a set'}
                </Button>
                <Button
                  className="primary small"
                  disabled={!!ask.responding}
                  aria-label={askLabel}
                  onClick={() => {
                    onClose()
                    ask.showAsk({
                      kind: 'file',
                      courseId,
                      artifactId: material.id,
                      name: material.file_name,
                      text: '',
                    })
                  }}
                >
                  <MessageCircleQuestion size={16} />
                  <span className="ask-long">{askLabel}</span>
                  <span className="ask-short">{zh || ask.responding ? askLabel : 'Ask'}</span>
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </Dialog>
  )
}
