'use client'
import { ReadingMode, ReadingText, ReadingToggle, SlideText } from '@/features/bilingual/Reading'
import { Picker } from '@/design/Picker'
import { useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Globe,
  PenLine,
  Presentation,
} from 'lucide-react'
import { classroom, type Scene, type Lesson } from '@/lib/http/classroom'
import { splitAnswer } from '@/features/bilingual/parts'
import { AnswerPair } from '@/features/bilingual/AnswerPair'
import { useLang } from '@/lib/i18n'
import { useResource } from '@/hooks/useResource'
import { fileUrl } from '@/features/resources/files'
import { Blank, Button, Loading, PageHead } from '@/design/ui'
import { Markdown } from '@/design/Markdown'
import { Whiteboard, type Stroke } from './Whiteboard'

import { Quiz, type QuizResult } from './Quiz'

function Demonstration({ scene }: { scene: Extract<Scene, { type: 'interactive' }> }) {
  const zh = useLang().lang === 'zh'
  const url = fileUrl(scene.content.url)
  const html = scene.content.html
  if (!url && !html) return <Blank title={zh ? '暂无交互内容' : 'No interactive content available'} />
  return (
    <iframe
      className="lesson-interactive"
      src={url}
      srcDoc={url ? undefined : html}
      title={scene.title}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
    />
  )
}
export function Playback({
  courseId,
  lesson,
  onClose,
  standalone = false,
}: {
  lesson: Lesson
  courseId?: string
  onClose: () => void
  standalone?: boolean
}) {
  const zh = useLang().lang === 'zh'
  const [position, set] = useState(0)
  const [answers, update] = useState<Record<number, QuizResult>>({})
  const [strokes, draw] = useState<Stroke[]>([])
  const [board, show] = useState(false)
  const view = useRef<HTMLDivElement>(null)
  const scenes = Array.isArray(lesson.scenes) ? [...lesson.scenes].sort((a, b) => a.order - b.order) : []
  const scene = scenes[position]
  const narration = scene?.narration && splitAnswer(scene.narration)
  function go(index: number) {
    set(index)
    view.current?.scrollIntoView({ block: 'start' })
  }
  const icons = { slide: Presentation, quiz: ClipboardCheck, interactive: Globe }
  const labels = {
    slide: zh ? '讲解' : 'Slide',
    quiz: zh ? '阶段测验' : 'Quiz',
    interactive: zh ? '互动演示' : 'Interactive',
  }
  return (
    <ReadingMode key={lesson.id} courseId={courseId}>
      <div ref={view}>
        <PageHead title={<ReadingText text={lesson.title} />}>
          <div className="cluster">
            <ReadingToggle />
            <Button className="small" onClick={onClose}>
              <ArrowLeft size={15} />
              {standalone ? (zh ? '我的课程' : 'My courses') : zh ? '返回课堂列表' : 'All lessons'}
            </Button>
          </div>
        </PageHead>
        {scene?.content ? (
          <div className="lesson-player">
            <nav aria-label={zh ? '课堂章节' : 'Lesson sections'} className="lesson-select">
              {scenes.map((item, i) => {
                const Icon = icons[item.type] ?? Presentation
                return (
                  <button
                    type="button"
                    key={i}
                    aria-current={i === position ? 'step' : undefined}
                    onClick={() => go(i)}
                  >
                    <Icon size={17} />
                    <span>
                      {i + 1}. {item.title}
                    </span>
                  </button>
                )
              })}
              <Picker<number>
                wide
                value={position}
                label={zh ? '跳转到章节' : 'Jump to scene'}
                onChange={go}
                options={scenes.map((s, i) => ({ value: i, label: i + 1 + '. ' + s.title }))}
              />
            </nav>
            <div className="stack">
              <article className="panel inset stack lesson-scene">
                <header className="spread">
                  <div className="cluster">
                    <span className="pill">{labels[scene.type]}</span>
                    <span className="fine">
                      {position + 1} / {scenes.length}
                    </span>
                  </div>
                  <Button className="small" onClick={() => show(true)}>
                    <PenLine size={16} />
                    {zh ? '白板' : 'Whiteboard'}
                  </Button>
                </header>
                <progress
                  className="meter"
                  value={position + 1}
                  max={scenes.length}
                  aria-label={zh ? '课堂进度' : 'Lesson progress'}
                />
                <h2>
                  <ReadingText text={(scene.type === 'slide' && scene.content.heading) || scene.title} />
                </h2>
                {scene.type === 'slide' ? (
                  <>
                    {scene.content.subheading && (
                      <p className="muted">
                        <ReadingText text={scene.content.subheading} />
                      </p>
                    )}
                    {scene.content.blocks?.map((block, i) => {
                      if (block.kind === 'image')
                        return (
                          <img
                            key={i}
                            alt={scene.title}
                            src={block.value}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="lesson-figure"
                          />
                        )
                      if (block.kind === 'table')
                        return (
                          <div className="lesson-table" key={i}>
                            <table>
                              <tbody>
                                {block.rows.map((row, r) => (
                                  <tr key={r}>
                                    {row.map((cell, c) =>
                                      r === 0 ? (
                                        <th key={c} scope="col">
                                          {cell}
                                        </th>
                                      ) : (
                                        <td key={c}>{cell}</td>
                                      ),
                                    )}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )
                      if (block.kind === 'text')
                        return (
                          <SlideText key={i + ':' + block.value} source={block.value}>
                            <Markdown html>{block.value}</Markdown>
                          </SlideText>
                        )
                      return <Markdown key={i}>{'$$\n' + block.value + '\n$$'}</Markdown>
                    })}
                    {!!scene.content.bullets?.length && (
                      <ul className="lesson-bullets">
                        {scene.content.bullets?.map((point, i) => (
                          <li key={i}>
                            <ReadingText text={point}>
                              <Markdown>{point}</Markdown>
                            </ReadingText>
                          </li>
                        ))}
                      </ul>
                    )}
                    {scene.content.explanation && (
                      <section className="lesson-note">
                        <AnswerPair courseId={courseId} text={scene.content.explanation} />
                      </section>
                    )}
                  </>
                ) : scene.type === 'quiz' ? (
                  <Quiz
                    courseId={courseId}
                    questions={scene.content.questions ?? []}
                    result={answers[position] ?? { answers: {}, submitted: false }}
                    change={(value) => update((prev) => ({ ...prev, [position]: value }))}
                  />
                ) : (
                  <Demonstration scene={scene} />
                )}
                {scene.narration && (
                  <section className="lesson-note">
                    <h3>{zh ? '讲解' : 'Narration'}</h3>
                    {narration && narration.zh && narration.en ? (
                      <AnswerPair courseId={courseId} text={scene.narration} />
                    ) : (
                      <ReadingText text={scene.narration}>
                        <Markdown>{scene.narration}</Markdown>
                      </ReadingText>
                    )}
                  </section>
                )}
              </article>
              <div className="spread">
                <Button disabled={position === 0} onClick={() => go(position - 1)}>
                  <ChevronLeft size={16} />
                  {zh ? '上一节' : 'Previous'}
                </Button>
                {position === scenes.length - 1 ? (
                  <Button className="primary" onClick={onClose}>
                    {zh ? '完成课堂' : 'Finish lesson'}
                  </Button>
                ) : (
                  <Button className="primary" onClick={() => go(position + 1)}>
                    {zh ? '下一节' : 'Next'}
                    <ChevronRight size={16} />
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <Blank title={zh ? '没有可播放的章节' : 'No scenes available'} />
        )}
        {board && <Whiteboard strokes={strokes} draw={draw} onClose={() => show(false)} />}
      </div>
    </ReadingMode>
  )
}

export default function ClassroomPlayer({
  courseId,
  id,
  onClose,
}: {
  courseId: string
  id: string
  onClose: () => void
}) {
  const { data, loading, error, refresh } = useResource(id, () => classroom.get(id))
  const zh = useLang().lang === 'zh'
  if (loading) return <Loading />
  if (!data)
    return (
      <Blank title={zh ? '无法打开课堂' : 'Unable to open lesson'} detail={error}>
        <div className="cluster">
          <Button onClick={onClose}>{zh ? '返回' : 'Back'}</Button>
          <Button className="primary" onClick={refresh}>
            {zh ? '重试' : 'Retry'}
          </Button>
        </div>
      </Blank>
    )
  return <Playback courseId={courseId} lesson={data} onClose={onClose} />
}
