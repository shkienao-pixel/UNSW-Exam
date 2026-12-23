'use client'

import Link from 'next/link'
import { useEffect, Suspense } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { Blank, Button, Loading } from '@/design/ui'
import { useResource } from '@/hooks/useResource'
import { useAuth } from '@/lib/auth-context'
import { artifacts } from '@/lib/http/courses'
import { useLang } from '@/lib/i18n'
import { loginRoute } from '@/lib/return-route'
import { materialRoute, signedStorage, pdfLink } from '@/features/resources/files'

/** A bookmarked citation can be reopened later without keeping a temporary download URL. */
export default function MaterialPage() {
  return (
    <Suspense fallback={<Loading full />}>
      <ResolvedFile />
    </Suspense>
  )
}
function ResolvedFile() {
  const page = Number(useSearchParams().get('page'))
  const { courseId, artifactId } = useParams<{ courseId: string; artifactId: string }>()
  const request = materialRoute(courseId, Number(artifactId))
  const { user, loading, retry, restoreError } = useAuth()
  const { lang } = useLang()
  const zh = lang === 'zh'
  const router = useRouter()
  const link = useResource(user && request ? user.id + request : null, () =>
    artifacts.link(courseId, Number(artifactId)),
  )
  const target = signedStorage(link.data?.storage_url)
    ? pdfLink(link.data?.storage_url, /\.pdf$/i.test(link.data?.file_name || '') ? page : undefined)
    : undefined
  useEffect(() => {
    if (loading || restoreError) return
    if (!user) router.replace(loginRoute())
    else if (target) window.location.replace(target)
  }, [user, loading, restoreError, router, target])
  if (!restoreError && (!user || loading || link.loading))
    return <Loading full text={zh ? '正在确认资料访问权限…' : 'Checking file access…'} />
  return (
    <main className="page narrow">
      <Blank
        title={target ? link.data?.file_name : zh ? '暂时无法打开资料' : 'Unable to open material'}
        detail={
          target
            ? zh
              ? '如果没有开始下载，请手动打开。'
              : 'Open the file if the download did not start.'
            : restoreError ||
              link.error ||
              (zh ? '请在资料库中确认文件状态。' : 'Check the material in the course library.')
        }
      >
        {target ? (
          <a className="btn primary" href={target} rel="noreferrer noopener">
            {zh ? '打开文件' : 'Open file'}
          </a>
        ) : (
          <Button className="primary" onClick={restoreError ? retry : link.refresh} disabled={!request}>
            {zh ? '重试' : 'Retry'}
          </Button>
        )}
        <Link className="btn" href={request ? '/courses/' + courseId + '?view=resources' : '/dashboard'}>
          {zh ? '返回课程' : 'Back to course'}
        </Link>
      </Blank>
    </main>
  )
}
