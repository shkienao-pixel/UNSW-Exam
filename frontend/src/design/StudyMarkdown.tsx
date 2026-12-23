'use client'
import { lazy, Suspense } from 'react'

const Markdown = lazy(() => import('@/design/Markdown').then((m) => ({ default: m.Markdown })))
export function StudyMarkdown({ text }: { text: string }) {
  const raw = <span className="study-plain">{text}</span>
  return /[$`]|\\[([]|^#{1,5} |(\*\*|__)[^\n]+(\*\*|__)|^[*-] |^\d+[.)] |\]\(/m.test(text) ? (
    <Suspense fallback={raw}>
      <Markdown>{text}</Markdown>
    </Suspense>
  ) : (
    raw
  )
}
