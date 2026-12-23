'use client'
import { Blank, Button } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { AlertCircle } from 'lucide-react'
export default function PageError({ reset }: { reset: () => void }) {
  const { lang } = useLang()
  return (
    <div className="page narrow">
      <Blank icon={AlertCircle} title={lang === 'zh' ? '页面暂时无法显示' : 'Unable to display this page'}>
        <Button onClick={reset}>{lang === 'zh' ? '重新加载' : 'Try again'}</Button>
      </Blank>
    </div>
  )
}
