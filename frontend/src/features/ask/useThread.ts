'use client'
import { useEffect, useRef, useState } from 'react'
import { generate } from '@/lib/http/generation'
import { sourceParams, type QuestionSources } from '@/features/sources/selection'
import { humanizeError } from '@/lib/http/messages'
import { errorMessage } from '@/lib/http/client'
import { useLang } from '@/lib/i18n'
import { useWorkspace } from '@/features/workspace/Workspace'
import { useDock } from '@/features/windows/Dock'
import { keyFor, readThread, saveThread, contextFor, withoutDuplicateImage, type Message } from './history'

/** This hook is mounted with a key containing both the course and account. */
export function useThread(user: string, courseId: string, courseName: string) {
  const key = keyFor(user, courseId)
  const zh = useLang().lang === 'zh'
  const { wallet } = useWorkspace()
  const { ask } = useDock()
  const [thread, set] = useState(() => readThread(key))
  const [slow, setSlow] = useState(false)
  const [localFailure, flag] = useState(false)
  const busy = thread.at(-1)?.state === 'typing'
  const running = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      running.current?.abort()
      running.current = null
    },
    [],
  )
  useEffect(() => {
    if (!busy) flag(!saveThread(key, thread))
  }, [thread, busy, key])
  function clear() {
    running.current?.abort()
    running.current = null
    set([])
    setSlow(false)
  }
  function stop() {
    running.current?.abort()
  }
  async function send(
    question: string,
    image: File | undefined,
    source: QuestionSources,
    includeHistory = true,
  ) {
    if (running.current || !courseId) return
    const request = new AbortController()
    running.current = request
    const id = crypto.randomUUID()
    const prompt: Message = {
      role: 'user',
      content: question,
      source,
      image,
      attached: !!image,
      id: crypto.randomUUID(),
    }
    const reply: Message = { role: 'assistant', content: '', state: 'typing', id }
    const history = includeHistory ? contextFor(thread, source.selection) : []
    const { scope, mode, artifact } = sourceParams(source.selection)
    set((previous) => [...previous.slice(-58), prompt, reply])
    setSlow(false)
    const timer = setTimeout(() => {
      if (running.current === request) setSlow(true)
    }, 4000)
    function patch(value: Partial<Message>) {
      if (running.current !== request) return
      set((previous) => previous.map((m) => (m.id === id ? { ...m, ...value } : m)))
    }
    function finish(answer: string, sources: Message['sources'], imageUrl: Message['imageUrl']) {
      if (running.current !== request) return
      if (!answer?.trim() && !imageUrl)
        throw new Error(zh ? '未收到回答，请重试。' : 'The response was empty.')
      patch({ content: withoutDuplicateImage(answer, imageUrl), sources, imageUrl, state: undefined })
      ask.markReceived()
    }
    try {
      if (image) {
        const result = await generate.ask(courseId, question, scope, image, mode, request.signal, artifact)
        finish(result.answer, result.sources, result.image_url)
      } else {
        let answer = ''
        for await (const event of generate.askStream(
          courseId,
          question,
          scope,
          mode,
          request.signal,
          history,
          courseName,
          artifact,
        )) {
          if (request.signal.aborted) throw new DOMException('Aborted', 'AbortError')
          if (event.type === 'token') {
            clearTimeout(timer)
            answer += event.text
            patch({ content: answer })
          } else if (event.type === 'done') finish(event.answer || answer, event.sources, event.image_url)
          else if (event.type === 'error') {
            if (event.code === 'NO_STUDY_MATERIAL') throw new Error(humanizeError(event.code))
            if (event.code === 'ABORT') request.abort()
            throw new Error(event.message)
          }
        }
      }
    } catch (e) {
      if (request.signal.aborted) patch({ state: 'stopped' })
      else patch({ state: 'failed', error: errorMessage(e) })
    } finally {
      clearTimeout(timer)
      if (running.current === request) {
        running.current = null
        setSlow(false)
        void wallet.refresh()
      }
    }
  }
  return { thread, slow, busy, clear, stop, send, localFailure }
}
