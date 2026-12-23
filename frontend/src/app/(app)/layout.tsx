'use client'

import { Suspense, useEffect, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { loginRoute } from '@/lib/return-route'
import { useAuth } from '@/lib/auth-context'
import { GenerationProvider } from '@/features/jobs/Provider'
import { DockProvider } from '@/features/windows/Dock'
import { WorkspaceProvider } from '@/features/workspace/Workspace'
import { Shell } from '@/features/workspace/Shell'
import { Blank, Button, Loading } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import '@/features/workspace/shell.css'

export default function AppLayout({ children }: { children: ReactNode }) {
  const { user, loading, retry, restoreError, logout } = useAuth()
  const router = useRouter()
  const { lang } = useLang()
  useEffect(() => {
    if (!user && !loading && !restoreError) router.replace(loginRoute())
  }, [user, loading, restoreError, router])

  if (restoreError)
    return (
      <div className="page narrow">
        <Blank title={lang === 'zh' ? '无法连接学习空间' : 'Unable to connect'} detail={restoreError}>
          <Button onClick={retry} className="primary">
            {lang === 'zh' ? '重试' : 'Try again'}
          </Button>
          <Button onClick={logout}>{lang === 'zh' ? '退出登录' : 'Sign out'}</Button>
        </Blank>
      </div>
    )
  if (!user || loading) return <Loading full />
  return (
    <WorkspaceProvider key={user.id}>
      <GenerationProvider>
        <DockProvider>
          <Suspense fallback={<Loading full />}>
            <Shell>{children}</Shell>
          </Suspense>
        </DockProvider>
      </GenerationProvider>
    </WorkspaceProvider>
  )
}
