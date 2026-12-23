'use client'
import {
  useLayoutEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type ComponentPropsWithRef,
  type ReactNode,
  type CSSProperties,
} from 'react'
import { CircleAlert, CircleCheck, CircleHelp, Info, LoaderCircle, X, type LucideIcon } from 'lucide-react'
import { useLang } from '@/lib/i18n'

export function Button({
  busy,
  children,
  className = '',
  type = 'button',
  disabled,
  ...props
}: ComponentPropsWithRef<'button'> & { busy?: boolean }) {
  return (
    <button
      type={type}
      className={'btn ' + className}
      aria-busy={busy}
      disabled={disabled || busy}
      {...props}
    >
      {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

export function Tool({
  label,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} title={label} className={'tool ' + className} {...props} />
}

export function Loading({ full, text }: { full?: boolean; text?: string }) {
  const { lang } = useLang()
  return (
    <div role="status" className={'loading-state' + (full ? ' full' : '')}>
      <LoaderCircle className="animate-spin" size={26} aria-hidden />
      <span className={text ? '' : 'sr-only'}>{text || (lang === 'zh' ? '正在加载' : 'Loading')}</span>
    </div>
  )
}

export function Notice({
  children,
  tone = 'error',
}: {
  children: ReactNode
  tone?: 'info' | 'success' | 'error' | 'warning'
}) {
  const Icon = tone === 'success' ? CircleCheck : tone === 'info' ? Info : CircleAlert
  return children ? (
    <div className={'notice ' + tone} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon size={17} aria-hidden />
      <div>{children}</div>
    </div>
  ) : null
}

export function Blank({
  icon: Icon = CircleHelp,
  title,
  detail,
  children,
}: {
  icon?: LucideIcon
  title: ReactNode
  detail?: ReactNode
  children?: ReactNode
}) {
  return (
    <section className="panel blank-state">
      <Icon size={36} aria-hidden />
      <h2>{title}</h2>
      {detail && <p>{detail}</p>}
      {children}
    </section>
  )
}

export function PageHead({
  heading: Heading = 'h1',
  title,
  detail,
  children,
}: {
  heading?: 'h1' | 'h2'
  title: ReactNode
  detail?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="page-head">
      <div>
        <Heading>{title}</Heading>
        {detail && <p>{detail}</p>}
      </div>
      {children}
    </header>
  )
}

export function Dialog({
  title,
  children,
  onClose,
  width,
  busy,
  className = '',
}: {
  title: ReactNode
  children: ReactNode
  onClose: () => void
  width?: number
  busy?: boolean
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const { lang } = useLang()
  useLayoutEffect(() => {
    const el = ref.current!
    const previous = document.activeElement
    el.showModal()
    // Orient screen readers at the title and keep the close action first in the tab order.
    if (el.querySelector('.sheet-header button') === document.activeElement)
      el.querySelector('h2')?.focus({ preventScroll: true })
    return () => {
      el.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={'sheet ' + className}
      style={width ? ({ '--dialog-width': width + 'px' } as CSSProperties) : undefined}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      onClick={(e) => {
        if (busy || e.target !== ref.current) return
        const rect = e.currentTarget.getBoundingClientRect()
        if (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        )
          onClose()
      }}
    >
      <div className="sheet-header">
        <h2 tabIndex={-1} id={id}>
          {title}
        </h2>
        <Tool label={lang === 'zh' ? '关闭' : 'Close'} onClick={onClose} disabled={busy}>
          <X size={20} />
        </Tool>
      </div>
      <div className="sheet-body">{children}</div>
    </dialog>
  )
}

export function Confirm({
  title,
  detail,
  onClose,
  onConfirm,
  busy,
  error,
  label,
  danger,
}: {
  title: ReactNode
  detail: ReactNode
  onClose: () => void
  onConfirm: () => void
  busy?: boolean
  error?: string
  label?: ReactNode
  danger?: boolean
}) {
  const { lang } = useLang()
  return (
    <Dialog title={title} onClose={onClose} busy={busy}>
      <div className="muted">{detail}</div>
      <Notice>{error}</Notice>
      <div className="sheet-actions">
        <Button disabled={busy} onClick={onClose}>
          {lang === 'zh' ? '取消' : 'Cancel'}
        </Button>
        <Button busy={busy} onClick={onConfirm} className={danger ? 'destructive' : 'primary'}>
          {label || (lang === 'zh' ? '确认' : 'Confirm')}
        </Button>
      </div>
    </Dialog>
  )
}

export function Segments<K extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: K
  options: readonly (readonly [K, ReactNode])[]
  onChange: (key: K) => void
}) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map(([id, name]) => (
        <button type="button" key={id} aria-pressed={id === value} onClick={() => onChange(id)}>
          {name}
        </button>
      ))}
    </div>
  )
}

export function LanguageButton() {
  const { lang, setLang } = useLang()
  return (
    <button
      className="language"
      type="button"
      onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
      aria-label={lang === 'zh' ? 'Switch to English' : '切换至中文'}
    >
      {lang === 'zh' ? 'EN' : '中文'}
    </button>
  )
}
