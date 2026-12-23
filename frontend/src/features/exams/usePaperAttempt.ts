'use client'
import { useState, useEffect, useCallback } from 'react'
import { useLang } from '@/lib/i18n'
import { ApiError } from '@/lib/http/client'
import { exam } from '@/lib/http/exam'
import type { ExamQuestion, GradeResult } from '@/lib/types'
import { useWorkspace } from '@/features/workspace/Workspace'
import { initialAttempt, submission } from './answers'
import { readDraft, storeDraft, completeReceipt } from './draft'

type Recovery = 'idle' | 'checking' | 'pending' | 'unavailable' | 'missing'
type Review = 'single' | 'all' | null

function scrollTop() {
  document.getElementById('study-main')?.scrollTo({ top: 0 })
}

/** A single paper in this tab. Only an explicit submit can start grading. */
export function usePaperAttempt(course: string, questions: ExamQuestion[], key: string) {
  const zh = useLang().lang === 'zh'
  const {
    wallet: { refresh },
  } = useWorkspace()
  const [restored] = useState(() => readDraft(key, questions))
  const [attempt, setAttempt] = useState(() => {
    const state = initialAttempt(questions)
    return restored ? { ...state, answers: restored.answers, flags: restored.flags } : state
  })
  const [index, setIndex] = useState(restored?.index ?? 0)
  const [review, setReview] = useState<Review>(null)
  const [dirty, setDirty] = useState(!!restored)
  const [saved, setSaved] = useState(!!restored)
  const [requestId, setRequestId] = useState(restored?.requestId)
  const [recovery, setRecovery] = useState<Recovery>(restored?.requestId ? 'checking' : 'idle')
  const [checking, setChecking] = useState(0)
  const { flags, answers } = attempt
  const persist = useCallback(
    (id?: string) =>
      storeDraft(key, { ids: questions.map((q) => q.id), index, answers, flags, requestId: id }),
    [key, questions, index, answers, flags],
  )
  useEffect(() => {
    if (dirty && !review) setSaved(persist(requestId))
  }, [dirty, review, persist, requestId])
  useEffect(() => {
    if (!dirty || saved) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, saved])

  const clear = useCallback(() => {
    storeDraft(key, null)
    setRequestId(undefined)
    setRecovery('idle')
    setDirty(false)
    setSaved(false)
    setIndex(0)
    scrollTop()
  }, [key])
  const finish = useCallback(
    (results: GradeResult[]) => {
      clear()
      setAttempt((prev) => ({ ...prev, grades: results }))
      setReview('all')
      void refresh()
    },
    [clear, refresh],
  )

  const verifying = recovery === 'checking' || recovery === 'pending'
  // A reload or dropped connection is strictly read-only. A missing receipt
  // retains the same key for an explicit retry, even with a slow first POST.
  useEffect(() => {
    if (!requestId || !verifying) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let count = 0
    async function lookup(id: string) {
      try {
        const result = await exam.getSubmission(course, id, controller.signal)
        if (controller.signal.aborted) return
        if (result.status === 'done') {
          if (!completeReceipt(result.results, submission(questions, answers))) setRecovery('unavailable')
          else finish(result.results)
        } else if (result.status === 'expired') setRecovery('missing')
        else if (result.status === 'pending' && count < 90) {
          setRecovery('pending')
          timer = setTimeout(() => void lookup(id), Math.min(8000, 2000 + count++ * 750))
        } else setRecovery('unavailable')
      } catch (e) {
        if (!controller.signal.aborted)
          setRecovery(e instanceof ApiError && e.status === 404 ? 'missing' : 'unavailable')
      }
    }
    void lookup(requestId)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [course, requestId, questions, answers, verifying, checking, finish])
  function recheck() {
    setRecovery('checking')
    setChecking((value) => value + 1)
  }

  async function submit() {
    const payload = submission(questions, answers)
    if (!payload.length) throw new Error(zh ? '请至少作答一道题。' : 'Answer a question first.')
    const id = requestId ?? crypto.randomUUID()
    setRequestId(id)
    setSaved(persist(id))
    setDirty(true)
    try {
      const { results } = await exam.submitAnswers(course, payload, id)
      if (!completeReceipt(results, payload)) recheck()
      else finish(results)
    } catch (e) {
      if (
        e instanceof ApiError &&
        e.status >= 400 &&
        e.status < 500 &&
        e.status !== 408 &&
        e.status !== 409
      ) {
        setRequestId(undefined)
        setRecovery('idle')
        throw e
      }
      recheck()
    }
  }
  function answer(value: string) {
    const id = questions[index].id
    setDirty(true)
    setRecovery('idle')
    setRequestId(undefined)
    setAttempt((prev) => ({ ...prev, answers: { ...prev.answers, [id]: value } }))
  }
  function flag() {
    const id = questions[index].id
    setDirty(true)
    setAttempt((prev) => ({ ...prev, flags: { ...prev.flags, [id]: !prev.flags[id] } }))
  }
  function reset() {
    clear()
    setAttempt({ questions, flags: {}, answers: {}, grades: [] })
    setReview(null)
  }
  function go(i: number) {
    setIndex(i)
    if (review) setReview('single')
    scrollTop()
  }
  return {
    attempt,
    index,
    review,
    setReview,
    dirty,
    saved,
    submit,
    go,
    answer,
    flag,
    reset,
    recovery,
    recheck,
    locked: verifying || recovery === 'unavailable',
  }
}
