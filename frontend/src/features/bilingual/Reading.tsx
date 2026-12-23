'use client'

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Languages } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { StudyMarkdown } from '@/design/StudyMarkdown'
import { useAnswer } from './useAnswer'
import { otherLanguage, splitAnswer } from './parts'
import './reading.css'

type Mode = { courseId?: string; enabled: boolean; toggle: () => void }
const Reading = createContext<Mode | null>(null)

// Captions are opt-in. Unlike an answer, a topic may be in a very large
// tree. Only render a translation for visible, expanded material.
export function ReadingMode({
  courseId,
  preferenceKey,
  children,
}: {
  courseId?: string
  preferenceKey?: string
  children: ReactNode
}) {
  const [enabled, set] = useState(() => {
    try {
      return !!preferenceKey && sessionStorage.getItem(preferenceKey) === '1'
    } catch {
      return false
    }
  })
  function toggle() {
    set(!enabled)
    if (!preferenceKey) return
    try {
      if (enabled) sessionStorage.removeItem(preferenceKey)
      else sessionStorage.setItem(preferenceKey, '1')
    } catch {
      /* The control also works with storage blocked. */
    }
  }
  return <Reading.Provider value={{ courseId, enabled, toggle }}>{children}</Reading.Provider>
}
export function ReadingToggle() {
  const mode = useContext(Reading)
  const zh = useLang().lang === 'zh'
  if (!mode?.courseId) return null
  return (
    <button type="button" className="reading-switch" onClick={mode.toggle} aria-pressed={mode.enabled}>
      <Languages size={16} />
      {zh ? '中英对照' : 'Bilingual'}
    </button>
  )
}

type Title = { text: string; translations?: { en: string; zh: string }; children?: ReactNode }
export function ReadingText({ text, translations, children }: Title) {
  const mode = useContext(Reading)
  const { lang } = useLang()
  const original = children ?? text
  const stored = text.includes('【') ? splitAnswer(text) : null
  if (stored?.en && stored.zh)
    return (
      <>
        <span lang="en">{stored.en}</span>
        <span className="reading-line" lang="zh">
          {stored.zh}
        </span>
      </>
    )
  if (translations) {
    const other = lang === 'zh' ? 'en' : 'zh'
    return (
      <>
        <span lang={lang}>{translations[lang]}</span>
        {mode?.enabled && (
          <span className="reading-line" lang={other}>
            {translations[other]}
          </span>
        )}
      </>
    )
  }
  if (!mode?.enabled || !mode.courseId || !text.trim()) return <>{original}</>
  return (
    <>
      {original}
      <Caption key={text} text={text} courseId={mode.courseId} rich={!!children} />
    </>
  )
}

// Read only the visible text of a rendered, sanitised slide. Never use HTML,
// image URLs or private marks from the drawing board as input.
export function SlideText({ source, children }: { source: string; children: ReactNode }) {
  const mode = useContext(Reading)
  const content = useRef<HTMLDivElement>(null)
  const [text, keep] = useState('')
  useEffect(() => {
    keep(mode?.enabled ? (content.current?.innerText.trim() ?? '') : '')
  }, [mode?.enabled, source])
  return (
    <div className="slide-reading">
      <div ref={content}>{children}</div>
      {mode?.enabled && mode.courseId && text && (
        <Caption key={text} text={text} courseId={mode.courseId} rich />
      )}
    </div>
  )
}

function Caption({ text, courseId, rich }: { text: string; courseId: string; rich: boolean }) {
  const zh = useLang().lang === 'zh'
  const mark = useRef<HTMLSpanElement>(null)
  const [seen, show] = useState(false)
  useEffect(() => {
    const el = mark.current
    if (!el) return
    if (!('IntersectionObserver' in window)) {
      show(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return
        show(true)
        observer.disconnect()
      },
      { rootMargin: '40px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const { values, failed, missing } = useAnswer(courseId, text, seen)
  if (values.shared) return null
  const target = otherLanguage(text)
  const line = values[target]
  if (line)
    return rich ? (
      <div className="reading-line" lang={target}>
        <StudyMarkdown text={line} />
      </div>
    ) : (
      <span className="reading-line" lang={target}>
        {line}
      </span>
    )
  return (
    <span ref={mark} className="reading-line" aria-busy={!!missing && !failed}>
      {failed
        ? zh
          ? '暂缺译文'
          : 'Translation unavailable'
        : missing
          ? zh
            ? '翻译中…'
            : 'Translating…'
          : null}
    </span>
  )
}
