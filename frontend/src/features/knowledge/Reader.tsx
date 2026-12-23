'use client'
import { Picker } from '@/design/Picker'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ListTree } from 'lucide-react'
import { Blank, Button, Segments } from '@/design/ui'
import { Markdown } from '@/design/Markdown'
import { useLang } from '@/lib/i18n'
import { asContent, guideOf, text, type ReadingMode } from './document'
import { Guide } from './Guide'
import './knowledge.css'

interface Entry {
  title: string
  level: number
  node: HTMLElement
}

export default function Reader({ raw, courseId }: { raw: unknown; courseId?: string }) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const [mode, setMode] = useState<ReadingMode | null>(null)
  const [toc, setToc] = useState<Entry[]>([])
  const [active, select] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const content = useRef<HTMLElement>(null)
  const { format, value } = useMemo(() => asContent(raw), [raw])
  const structured = format === 'summary_v1' || format === 'json'
  const bilingual = useMemo(
    () => structured && /"[^"]+_(zh|en)"\s*:/.test(JSON.stringify(value)),
    [structured, value],
  )
  const reading = mode ?? (bilingual ? 'both' : lang)
  const guide = useMemo(() => (structured ? guideOf(value, reading) : null), [structured, value, reading])
  useEffect(() => {
    if (!content.current) return
    const items = content.current.querySelectorAll<HTMLElement>(structured ? '[data-heading]' : 'h1,h2,h3')
    const entries = Array.from(items).map((node) => ({
      node,
      title: node.dataset.heading || node.innerText,
      level: structured ? 1 : Number(node.tagName.slice(1)),
    }))
    setToc(entries)
    if (!entries.length || !window.IntersectionObserver) return
    const visible = new Set<HTMLElement>()
    const observer = new IntersectionObserver(
      (changes) => {
        for (const change of changes) {
          if (change.isIntersecting) visible.add(change.target as HTMLElement)
          else visible.delete(change.target as HTMLElement)
        }
        const index = entries.findIndex((e) => visible.has(e.node))
        if (index >= 0) select(index)
      },
      { rootMargin: '0px 0px -60% 0px' },
    )
    entries.forEach((e) => observer.observe(e.node))
    return () => observer.disconnect()
  }, [structured, guide, value, zh])
  function goto(index: number) {
    const node = toc[index]?.node
    if (!node) return
    const group = node.closest('details')
    if (group) group.open = true
    select(index)
    node.scrollIntoView({ block: 'start' })
    node.tabIndex = -1
    node.focus({ preventScroll: true })
  }
  function toggleAll() {
    content.current
      ?.querySelectorAll('details.guide-chapter')
      .forEach((group) => ((group as HTMLDetailsElement).open = !expanded))
    setExpanded(!expanded)
  }
  const hasGuide =
    guide && (guide.title || guide.overview || guide.chapters.length || guide.recap || guide.questions.length)
  return (
    <div className={'study-reader' + (toc.length > 1 ? ' with-toc' : '')}>
      {toc.length > 1 && (
        <nav className="guide-toc" aria-label={zh ? '章节目录' : 'Contents'}>
          <h2 className="cluster fine">
            <ListTree size={15} />
            {zh ? '目录' : 'Contents'}
          </h2>
          {toc.map((entry, i) => (
            <button
              type="button"
              data-level={entry.level}
              aria-current={i === active ? 'location' : undefined}
              key={i}
              onClick={() => goto(i)}
            >
              {entry.title}
            </button>
          ))}
          <Picker<number>
            wide
            value={active}
            onChange={goto}
            label={zh ? '跳转到章节' : 'Jump to a section'}
            options={toc.map(({ title }, i) => ({ value: i, label: i + 1 + '. ' + title }))}
          />
        </nav>
      )}
      <article className="guide-body stack" ref={content}>
        {hasGuide && guide ? (
          <>
            <div className="spread">
              {bilingual && (
                <Segments<ReadingMode>
                  label={zh ? '讲义语言' : 'Document language'}
                  value={reading}
                  onChange={setMode}
                  options={[
                    ['both', zh ? '双语对照' : 'Both'],
                    ['zh', '中文'],
                    ['en', 'English'],
                  ]}
                />
              )}
              {!!guide.chapters.length && (
                <Button className="small" onClick={toggleAll}>
                  {expanded ? (zh ? '全部收起' : 'Collapse all') : zh ? '全部展开' : 'Expand all'}
                </Button>
              )}
            </div>
            <Guide doc={guide} courseId={!bilingual || reading === 'both' ? courseId : undefined} />
          </>
        ) : structured && value && Object.keys(Object(value)).length ? (
          <pre className="panel inset guide-source">{JSON.stringify(value, null, 2)}</pre>
        ) : text(value) ? (
          <Markdown className="panel inset guide-prose" html={format === 'html'}>
            {text(value)}
          </Markdown>
        ) : (
          <Blank title={zh ? '暂无内容' : 'No content yet'} />
        )}
      </article>
    </div>
  )
}
