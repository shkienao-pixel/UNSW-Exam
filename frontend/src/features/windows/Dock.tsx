'use client'
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

export type AskRequest =
  | { courseId: string; kind: 'review'; text: string; question: string }
  | { courseId: string; kind: 'topic'; text: string }
  | { courseId: string; kind: 'file'; text: string; artifactId: number; name: string }

/** Window visibility stays separate from high-frequency editor and streaming state. */
function useDockState() {
  const [courseId, select] = useState<string>()
  const [note, setNote] = useState<{ courseId?: string } | null>(null)
  const [visible, setVisible] = useState(false)
  const [started, start] = useState(false)
  const [unread, count] = useState(0)
  const [prefill, prepare] = useState<AskRequest>()
  const [responding, setResponding] = useState<string>()
  const open = useRef(false)
  const showAsk = useCallback((question?: AskRequest) => {
    start(true)
    setVisible(true)
    open.current = true
    count(0)
    if (question) {
      select(question.courseId)
      prepare((prev) =>
        prev?.courseId === question.courseId &&
        prev.text === question.text &&
        ((prev.kind === 'review' && question.kind === 'review' && prev.question === question.question) ||
          (prev.kind === 'file' && question.kind === 'file' && prev.artifactId === question.artifactId))
          ? prev
          : question,
      )
    }
  }, [])
  const markReceived = useCallback(() => {
    if (!open.current) count((n) => n + 1)
  }, [])
  const hideAsk = useCallback(() => {
    open.current = false
    setVisible(false)
  }, [])
  const clearPrefill = useCallback(() => prepare(undefined), [])
  const setCourseContext = useCallback((course: string) => {
    select(course)
    count(0)
    prepare((prev) => (prev?.courseId === course ? prev : undefined))
  }, [])
  return {
    ask: {
      started,
      visible,
      courseId,
      prefill,
      responding,
      setResponding,
      unread,
      setCourseContext,
      markReceived,
      hideAsk,
      showAsk,
      clearPrefill,
    },
    note,
    openNotes: (selected?: string) => setNote((current) => current ?? { courseId: selected }),
    closeNotes: () => setNote(null),
  }
}
const Dock = createContext<ReturnType<typeof useDockState> | null>(null)
export function DockProvider({ children }: { children: ReactNode }) {
  const state = useDockState()
  return <Dock.Provider value={state}>{children}</Dock.Provider>
}
export function useDock() {
  const value = useContext(Dock)
  if (!value) throw new Error('Missing DockProvider')
  return value
}
