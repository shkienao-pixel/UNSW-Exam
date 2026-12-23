'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { useResource } from '@/hooks/useResource'
import { useAuth } from '@/lib/auth-context'
import { enrollments, courses } from '@/lib/http/courses'
import { credits } from '@/lib/http/account'
import type { Course } from '@/lib/types'

export const DEMO_COURSE = 'COMP9517'
function useCatalog() {
  const { role, user } = useAuth()
  const guest = role === 'guest'
  const account = user?.id ?? null
  const catalog = useResource(account, courses.list)
  const enrollment = useResource(guest ? null : account, enrollments.status)
  const wallet = useResource(guest ? null : account, credits.balance)
  const all = catalog.data ?? []
  const visible = guest ? all.filter((course) => course.code === DEMO_COURSE) : all
  const ids = new Set(enrollment.data?.enrolled_course_ids)
  const mine = visible.filter((course) => guest || ids.has(course.id))
  const available = guest ? [] : visible.filter((course) => !ids.has(course.id))
  const balance = wallet.data?.balance ?? null

  async function enroll(course: Course) {
    const status = enrollment.data
    if (!status || !status.slots_remaining || ids.has(course.id) || guest) return
    await enrollments.enroll(course.id)
    enrollment.mutate((prev) => ({
      ...prev,
      enrolled_course_ids: [...prev.enrolled_course_ids, course.id],
      slots_remaining: Math.max(0, prev.slots_remaining - 1),
      slots_used: prev.slots_used + 1,
    }))
    void wallet.refresh()
    void enrollment.refresh()
  }
  return {
    catalog,
    enrollment,
    wallet,
    balance,
    visible,
    mine,
    available,
    guest,
    enroll,
    loading: (!catalog.data && catalog.loading) || (!enrollment.data && enrollment.loading),
    error: catalog.error || enrollment.error,
    retry() {
      void catalog.refresh()
      void enrollment.refresh()
    },
  }
}
const Workspace = createContext<ReturnType<typeof useCatalog> | null>(null)
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const value = useCatalog()
  return <Workspace.Provider value={value}>{children}</Workspace.Provider>
}
export function useWorkspace() {
  const value = useContext(Workspace)
  if (!value) throw new Error('Missing WorkspaceProvider')
  return value
}
