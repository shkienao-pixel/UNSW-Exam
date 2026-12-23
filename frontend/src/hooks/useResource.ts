'use client'

import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react'
import { errorMessage } from '@/lib/http/client'

interface Resource<T> {
  key: string | null
  data: T | undefined
  loading: boolean
  error: string
}

/** Scope every result to the key that requested it, including overlapping refreshes. */
export function useResource<T>(key: string | null, load: () => Promise<T>) {
  const [state, setState] = useState<Resource<T>>({ key: null, data: undefined, loading: false, error: '' })
  const request = useRef(0)
  const fetcher = useRef(load)
  useEffect(() => {
    fetcher.current = load
  }, [load])

  const refresh = useCallback(async () => {
    const id = ++request.current
    if (key === null) return
    setState((last) => ({ key, data: last.key === key ? last.data : undefined, loading: true, error: '' }))
    try {
      const data = await fetcher.current()
      if (request.current === id) setState({ key, data, loading: false, error: '' })
    } catch (e) {
      if (request.current === id) setState((last) => ({ ...last, error: errorMessage(e), loading: false }))
    }
  }, [key])
  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) void refresh()
    })
    return () => {
      active = false
      request.current++
    }
  }, [refresh])

  const mutate = useCallback(
    (value: SetStateAction<T>) => {
      request.current++
      setState((last) => {
        if (last.key !== key || last.data === undefined) return last
        const data = typeof value === 'function' ? (value as (v: T) => T)(last.data) : value
        return { key, data, loading: false, error: '' }
      })
    },
    [key],
  )
  const current = state.key === key && key !== null
  return {
    data: current ? state.data : undefined,
    loading: current ? state.loading : key !== null,
    error: current ? state.error : '',
    refresh,
    mutate,
  }
}
