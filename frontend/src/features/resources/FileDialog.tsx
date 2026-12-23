'use client'
import { rates } from '@/features/credits/pricing'
import { useState } from 'react'
import Link from 'next/link'
import { FileReaderView } from './FileReaderView'
import { Button, Dialog, Notice, Loading, Blank } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { artifacts } from '@/lib/http/courses'
import { ApiError, errorMessage } from '@/lib/http/client'
import { sessionKey } from '@/lib/session'
import { FilePractice } from './FilePractice'
import { useWorkspace } from '@/features/workspace/Workspace'
import type { Artifact } from '@/lib/types'
import { FileCategory } from './UploadPanel'
import { useResource } from '@/hooks/useResource'
import { fileUrl, signedStorage } from './files'

type Action = { type: 'edit' | 'unlock' | 'preview'; file: Artifact } | { type: 'all'; count: number }
export type FileAction = Action

export function FileDialog({
  action,
  courseId,
  onClose,
  onChange,
  onUnlocked,
  reload,
}: {
  action: Action
  courseId: string
  onClose: () => void
  onChange: (file: Artifact) => void
  onUnlocked?: (file: Artifact) => void
  reload: () => void
}) {
  const { wallet, balance, mine, guest } = useWorkspace()
  const [practise, setPractise] = useState(false)
  const zh = useLang().lang === 'zh'
  const file = action.type === 'all' ? null : action.file
  const [category, setCategory] = useState(file?.doc_type ?? 'lecture')
  const [busy, setBusy] = useState(false)
  const [checking, check] = useState(false)
  const [error, setError] = useState('')
  const cost = (action.type === 'all' ? action.count : 1) * rates.unlock_upload
  const previewId =
    action.type === 'preview' &&
    (signedStorage(file?.storage_url) ||
      (!file?.storage_url && (file?.storage_path || file?.is_locked === false)))
      ? action.file.id
      : null
  const link = useResource(previewId ? courseId + ':' + previewId : null, () =>
    artifacts.link(courseId, previewId!),
  )
  const url = fileUrl(previewId ? link.data?.storage_url : file?.storage_url)
  const edit = action.type === 'edit'
  const insufficient = !edit && !checking && balance !== null && balance < cost
  if (action.type === 'preview') {
    const material = action.file
    const ready =
      !guest &&
      material.status === 'approved' &&
      !material.is_locked &&
      material.course_id === courseId &&
      mine.some((c) => c.id === courseId)
    if (ready && practise)
      return <FilePractice file={material} done={onClose} close={() => setPractise(false)} />
    if (!url)
      return (
        <Dialog title={action.file.file_name} onClose={onClose}>
          {link.loading ? (
            <Loading />
          ) : (
            <Blank title={zh ? '暂时无法打开文件' : 'Could not open file'} detail={link.error}>
              <Button onClick={link.refresh}>{zh ? '重试' : 'Retry'}</Button>
            </Blank>
          )}
        </Dialog>
      )
    return (
      <FileReaderView
        material={material}
        url={url}
        ready={ready}
        onClose={onClose}
        makeSet={() => setPractise(true)}
      />
    )
  }

  async function confirm() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (action.type === 'edit') {
        const updated = await artifacts.updateDocType(courseId, action.file.id, category)
        onChange({ ...action.file, doc_type: updated.doc_type })
      } else if (action.type === 'unlock') {
        const session = sessionKey()
        let unlocked: Artifact | undefined
        if (!checking) {
          try {
            const result = await artifacts.unlock(courseId, action.file.id)
            if (result.ok)
              unlocked = {
                ...action.file,
                is_locked: false,
                storage_url: result.storage_url ?? action.file.storage_url,
              }
          } catch (e) {
            if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408) throw e
          }
        }
        if (!session || session !== sessionKey()) return
        if (!unlocked) {
          // A missing receipt is not a failed purchase. Recheck only this account and document.
          check(true)
          const rows = await artifacts.list(courseId).catch(() => [])
          if (session !== sessionKey()) return
          unlocked = rows.find(
            (row) =>
              row.course_id === courseId &&
              row.id === action.file.id &&
              row.status === 'approved' &&
              row.is_locked === false,
          )
          if (!unlocked) {
            setError(
              zh
                ? '还没查到解锁结果。可以再核对一次，或稍后刷新资料库。核对不会扣费。'
                : 'Access is unconfirmed. Check again or refresh the library later. Checking is free.',
            )
            return
          }
        }
        onChange(unlocked)
        void wallet.refresh()
        if (!unlocked.storage_url) reload()
        if (onUnlocked) {
          onUnlocked(unlocked)
          return
        }
      } else if (action.type === 'all') {
        const result = await artifacts.unlockAll(courseId)
        if (!result.ok) throw new Error(zh ? '解锁未完成' : 'Unlock failed')
        void wallet.refresh()
        reload()
      }
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={edit ? (zh ? '修改分类' : 'Change category') : zh ? '解锁课程资料' : 'Unlock materials'}
      onClose={onClose}
      busy={busy}
    >
      <p className="break-words">
        {file?.file_name ??
          (action.type === 'all'
            ? zh
              ? '全部已审核的锁定资料，共 ' + action.count + ' 份'
              : 'All ' + action.count + ' locked files in this course'
            : '')}
      </p>
      {edit ? (
        <FileCategory value={category} set={setCategory} disabled={busy} />
      ) : (
        <>
          <div className="spread">
            <span className="muted">{zh ? '解锁费用' : 'Unlock cost'}</span>
            <b>
              {cost} {zh ? '积分' : 'credits'}
            </b>
          </div>
          <p className="fine">
            {zh
              ? '每份 ' + rates.unlock_upload + ' 积分，解锁后可阅读原文。'
              : rates.unlock_upload + ' credits per file for access to the original.'}{' '}
            {balance !== null && (zh ? '可用积分 ' : 'Balance ') + balance}
          </p>
        </>
      )}
      <Notice>{error}</Notice>
      <div className="sheet-actions">
        <Button disabled={busy} onClick={onClose}>
          {zh ? '取消' : 'Cancel'}
        </Button>
        {insufficient ? (
          <Link prefetch={false} href="/credits" className="btn primary">
            {zh ? '积分不足，去充值' : 'Buy credits'}
          </Link>
        ) : (
          <Button
            className="primary"
            onClick={confirm}
            disabled={edit && category === file?.doc_type}
            busy={busy}
          >
            {edit
              ? zh
                ? '保存'
                : 'Save'
              : checking
                ? zh
                  ? '核对解锁状态'
                  : 'Check access'
                : zh
                  ? '确认解锁'
                  : 'Confirm unlock'}
          </Button>
        )}
      </div>
    </Dialog>
  )
}
