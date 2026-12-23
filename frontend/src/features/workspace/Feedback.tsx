'use client'
import { useState } from 'react'
import { usePathname } from 'next/navigation'
import { Button, Dialog, Notice } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { feedback } from '@/lib/http/account'
import { errorMessage } from '@/lib/http/client'

export function Feedback({ onClose }: { onClose: () => void }) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const path = usePathname()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  async function submit() {
    if (!message.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await feedback.submit(message.trim(), path)
      setDone(true)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog title={zh ? '问题反馈' : 'Feedback'} onClose={onClose} busy={busy}>
      {done ? (
        <>
          <Notice tone="success">{zh ? '反馈已提交，谢谢你的建议。' : 'Thanks for your feedback.'}</Notice>
          <Button className="primary" onClick={onClose}>
            {zh ? '完成' : 'Done'}
          </Button>
        </>
      ) : (
        <>
          <textarea
            className="control"
            aria-label={zh ? '反馈内容' : 'Message'}
            placeholder={zh ? '你遇到了什么问题？' : 'What happened?'}
            value={message}
            maxLength={2000}
            rows={5}
            onChange={(e) => setMessage(e.target.value)}
          />
          <Notice>{error}</Notice>
          <div className="spread">
            <span className="fine">{message.length} / 2,000</span>
            <Button className="primary" onClick={submit} busy={busy} disabled={!message.trim()}>
              {zh ? '提交反馈' : 'Send feedback'}
            </Button>
          </div>
        </>
      )}
    </Dialog>
  )
}
