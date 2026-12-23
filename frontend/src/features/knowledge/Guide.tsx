'use client'
import { useState } from 'react'
import { AnswerPair } from '@/features/bilingual/AnswerPair'
import { ChevronDown } from 'lucide-react'
import { Markdown } from '@/design/Markdown'
import { useLang } from '@/lib/i18n'
import type { Guide as Document, Chapter } from './document'

function Passage({ children }: { children: string }) {
  return children.includes('【English】') && children.includes('【中文】') ? (
    <AnswerPair text={children} />
  ) : (
    <Markdown>{children}</Markdown>
  )
}

function Term({ term, definition, courseId }: { term: string; definition: string; courseId?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="guide-term" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{term}</summary>
      {open && <AnswerPair text={definition} courseId={courseId} />}
    </details>
  )
}

function Points({ items }: { items: string[] }) {
  return (
    <ul>
      {items.map((item, index) => (
        <li key={index}>
          <Passage>{item}</Passage>
        </li>
      ))}
    </ul>
  )
}
function ChapterContent({ item, courseId }: { item: Chapter; courseId?: string }) {
  const zh = useLang().lang === 'zh'
  return (
    <div className="guide-copy readable">
      {item.content && <Passage>{item.content}</Passage>}
      {item.sections.map((sub, i) => (
        <section key={i}>
          {sub.title && <h3>{sub.title}</h3>}
          {sub.points.length > 0 && <Points items={sub.points} />}
        </section>
      ))}
      {item.terms.length > 0 && (
        <section>
          <h3>{zh ? '关键术语' : 'Key terms'}</h3>
          {item.terms.map(({ term, definition }, i) => (
            <Term key={i} courseId={courseId} term={term} definition={definition} />
          ))}
        </section>
      )}
      {item.formulas.length > 0 && (
        <section>
          <h3>{zh ? '关键公式' : 'Formulas'}</h3>
          {item.formulas.map((formula, i) => (
            <Markdown className="guide-formula" key={i}>
              {formula.includes('$') || formula.startsWith('\\[') ? formula : '$$\n' + formula + '\n$$'}
            </Markdown>
          ))}
        </section>
      )}
      {(
        [
          [zh ? '必须掌握' : 'Must know', item.must, 'focus'],
          [zh ? '答题提示' : 'Exam tips', item.tips, 'tips'],
          [zh ? '易错点' : 'Common mistakes', item.avoid, 'mistakes'],
        ] as const
      ).map(
        ([title, items, style]) =>
          items.length > 0 && (
            <section key={style} className={'guide-aside ' + style}>
              <h3>{title}</h3>
              <Points items={items} />
            </section>
          ),
      )}
    </div>
  )
}
export function Guide({ doc, courseId }: { doc: Document; courseId?: string }) {
  const zh = useLang().lang === 'zh'
  const weight = {
    high: zh ? '高权重' : 'High weight',
    medium: zh ? '中等权重' : 'Medium weight',
    low: zh ? '低权重' : 'Low weight',
  }
  return (
    <>
      {(doc.title || doc.overview) && (
        <div className="panel inset guide-intro">
          {doc.title && <h2 className="section-title">{doc.title}</h2>}
          {doc.overview && <Passage>{doc.overview}</Passage>}
        </div>
      )}
      {doc.chapters.map((item, i) => (
        <details key={i} className="panel guide-chapter" open={i === 0}>
          <summary data-heading={item.title}>
            <span className="overline">{item.label}</span>
            <h2>{item.title}</h2>
            {item.weight && <span className={'pill weight-' + item.weight}>{weight[item.weight]}</span>}
            <ChevronDown size={17} />
          </summary>
          <ChapterContent item={item} courseId={courseId} />
        </details>
      ))}
      {doc.recap && (
        <section className="panel inset guide-intro">
          <h2 className="section-title" data-heading="">
            {zh ? '考前速记' : 'Quick recap'}
          </h2>
          <Passage>{doc.recap}</Passage>
        </section>
      )}
      {!!doc.questions.length && (
        <section className="panel inset guide-intro readable">
          <h2 className="section-title" data-heading="">
            {zh ? '可能的考题' : 'Likely exam questions'}
          </h2>
          <Points items={doc.questions} />
        </section>
      )}
    </>
  )
}
