'use client'
import { createContext, useContext, useCallback, useMemo, useSyncExternalStore } from 'react'
import { useAuth } from '@/lib/auth-context'
import { translateTexts } from '@/lib/http/generation'
import { splitAnswer, missingPart, readableText } from './parts'
import { TranslationStore } from './translator'

// Auth replaces the user object on sign-out or an account change. Neither the answer nor
// its translation is written to persistent browser storage or placed in a shared server cache.
export const TranslationContext = createContext<TranslationStore | null>(null)
const sessions = new WeakMap<object, TranslationStore>()
const noop = () => {}
export function useAnswer(courseId: string | undefined, source: string, active = true) {
  const { user } = useAuth()
  const provided = useContext(TranslationContext)
  const owner = provided ?? user
  const parts = useMemo(() => splitAnswer(source), [source])
  const missing = missingPart(parts)
  const { target, text } = missing ?? {}
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!active || !owner || !courseId || !target || !text) return noop
      let store = provided ?? sessions.get(owner)
      if (!store) {
        store = new TranslationStore(translateTexts)
        sessions.set(owner, store)
      }
      return store.listen(courseId, target, text, notify)
    },
    [active, owner, provided, courseId, target, text],
  )
  const result = useSyncExternalStore(
    subscribe,
    () =>
      owner && courseId && target && text
        ? (provided ?? sessions.get(owner))?.read(courseId, target, text)
        : undefined,
    () => undefined,
  )
  const values = target && result ? { ...parts, [target]: result } : parts
  const retry = () => {
    if (owner && courseId && target && text) (provided ?? sessions.get(owner))?.retry(courseId, target, text)
  }
  return {
    values,
    copyText: readableText(values),
    missing: active && owner && courseId && target && !result ? target : undefined,
    failed: result === null,
    retry,
  }
}
