'use client'
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import './picker.css'

type Key = string | number
export type Choice<T extends Key = string> = {
  value: T
  label: string
  detail?: string
  meta?: string
  keywords?: string
  disabled?: boolean
  icon?: ReactNode
}

interface Props<T extends Key> {
  label: string
  value: T
  options: readonly Choice<T>[]
  onChange: (value: T) => void
  disabled?: boolean
  placeholder?: string
  className?: string
  icon?: ReactNode
  trigger?: ReactNode
  title?: string
  wide?: boolean
  align?: 'start' | 'end'
}

/** Use the top layer so the choices stay above other dialogs and out of scroll clipping. */
export function Picker<T extends Key>(props: Props<T>) {
  const { label, value, disabled, options, placeholder, icon, className = 'control', trigger } = props
  const ref = useRef<HTMLButtonElement>(null)
  const [opened, setOpened] = useState(false)
  const id = useId()
  const row = options.find((o) => o.value === value)
  const locked = !!disabled || !options.length
  const show = opened && !locked
  return (
    <>
      <button
        ref={ref}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="dialog"
        aria-controls={show ? id : undefined}
        aria-expanded={show}
        data-value={value}
        disabled={locked}
        className={'picker-trigger ' + className}
        data-placeholder={!row || undefined}
        onClick={() => setOpened(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setOpened(true)
          }
        }}
      >
        {icon}
        <span className="picker-caption">{trigger ?? row?.label ?? placeholder ?? label}</span>
        <ChevronDown className="picker-chevron" size={15} strokeWidth={2.2} aria-hidden />
      </button>
      {show &&
        createPortal(
          <ChoicePanel {...props} id={id} anchor={ref} close={() => setOpened(false)} />,
          document.body,
        )}
    </>
  )
}

type Panel<T extends Key> = Props<T> & {
  id: string
  anchor: RefObject<HTMLButtonElement | null>
  close: () => void
}

function ChoicePanel<T extends Key>({
  id,
  label,
  title,
  options,
  value,
  onChange,
  anchor,
  close,
  wide,
  align = 'start',
}: Panel<T>) {
  const zh = useLang().lang === 'zh'
  const panel = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [filter, setFilter] = useState('')
  const visible = filter.trim()
    ? options.filter((o) =>
        [o.label, o.detail, o.meta, o.keywords].join(' ').toLowerCase().includes(filter.trim().toLowerCase()),
      )
    : options
  const available = visible.filter((o) => !o.disabled)
  const [hover, setHover] = useState<T | undefined>(value)
  const active = available.find((o) => o.value === hover) ?? available[0]
  const index = visible.findIndex((o) => o === active)
  const optionId = (i: number) => id + '-choice-' + i
  const searchable = options.length > 7

  useLayoutEffect(() => {
    const box = panel.current!
    const source = anchor.current!
    const place = () => {
      if (!source.isConnected) return
      const { innerWidth: w, innerHeight: h } = window
      const r = source.getBoundingClientRect()
      const mobile = w <= 620
      box.style.setProperty('--choice-width', Math.min(w - 24, Math.max(r.width, wide ? 368 : 286)) + 'px')
      if (mobile) return
      const below = h - r.bottom - 22
      const above = r.top - 22
      const up =
        below <
          Math.min(
            380,
            box.offsetHeight + (list.current ? list.current.scrollHeight - list.current.clientHeight : 0),
          ) && above > below
      box.dataset.above = String(up)
      box.style.setProperty('--choice-height', Math.max(108, Math.min(480, up ? above : below)) + 'px')
      const x = align === 'end' ? r.right - box.offsetWidth : r.left
      const y = up ? r.top - box.offsetHeight - 9 : r.bottom + 9
      box.style.setProperty('--choice-left', Math.max(12, Math.min(w - box.offsetWidth - 12, x)) + 'px')
      box.style.setProperty('--choice-top', Math.max(8, Math.min(h - box.offsetHeight - 8, y)) + 'px')
    }
    box.showModal()
    place()
    list.current?.focus({ preventScroll: true })
    const resizer = new ResizeObserver(place)
    resizer.observe(source)
    resizer.observe(box)
    window.addEventListener('resize', place)
    return () => {
      resizer.disconnect()
      window.removeEventListener('resize', place)
      box.close()
      if (source.isConnected && !source.disabled) source.focus({ preventScroll: true })
    }
  }, [anchor, wide, align])
  useLayoutEffect(() => {
    if (index >= 0) list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index, filter])
  function pick(o: Choice<T>) {
    if (o.disabled) return
    // A caller may move focus to a new chapter. Release the modal's focus trap first.
    flushSync(close)
    if (o.value !== value) onChange(o.value)
  }
  function keys(e: KeyboardEvent<HTMLDialogElement>) {
    e.stopPropagation()
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      return
    }
    if (e.target !== list.current && e.target !== search.current) return
    const typing = e.target === search.current
    if (e.key === 'Enter' || (e.key === ' ' && !typing)) {
      e.preventDefault()
      if (active) pick(active)
      return
    }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) && available.length) {
      if (typing && ['Home', 'End'].includes(e.key)) return
      e.preventDefault()
      const current = active ? available.indexOf(active) : 0
      const n = available.length
      const at =
        e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (current + (e.key === 'ArrowDown' ? 1 : -1) + n) % n
      setHover(available[at].value)
      list.current?.focus({ preventScroll: true })
    } else if (!typing && e.key.length === 1) {
      if (search.current) {
        e.preventDefault()
        search.current.focus()
        setFilter(e.key)
        setHover(undefined)
      } else {
        const found = available.find((o) => o.label.toLowerCase().startsWith(e.key.toLowerCase()))
        if (found) setHover(found.value)
      }
    }
  }
  return (
    <dialog
      ref={panel}
      aria-label={title ?? label}
      className="choice-panel"
      id={id}
      onKeyDown={keys}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === panel.current) {
          const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect()
          if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) close()
        }
      }}
    >
      <header className="choice-heading">
        <strong>{title ?? label}</strong>
        <span>{options.length}</span>
        <button type="button" aria-label={zh ? '关闭选择器' : 'Close picker'} onClick={close}>
          <X size={16} aria-hidden />
        </button>
      </header>
      {searchable && (
        <label className="choice-search">
          <Search size={16} aria-hidden />
          <input
            type="search"
            ref={search}
            value={filter}
            aria-label={zh ? '筛选选项' : 'Filter options'}
            placeholder={zh ? '搜索…' : 'Search…'}
            autoComplete="off"
            onChange={(e) => {
              setFilter(e.target.value)
              setHover(undefined)
            }}
          />
        </label>
      )}
      <div
        ref={list}
        className="choice-options"
        role="listbox"
        aria-label={label}
        tabIndex={0}
        aria-activedescendant={index < 0 ? undefined : optionId(index)}
      >
        {visible.map((o, i) => (
          <div
            key={o.value}
            id={optionId(i)}
            role="option"
            aria-selected={o.value === value}
            aria-disabled={o.disabled || undefined}
            data-value={o.value}
            data-active={i === index || undefined}
            onClick={() => pick(o)}
          >
            {o.icon && (
              <span className="choice-icon" aria-hidden>
                {o.icon}
              </span>
            )}
            <div className="choice-text">
              <div>
                <strong>{o.label}</strong>
                {o.meta && <small>{o.meta}</small>}
              </div>
              {o.detail && <p>{o.detail}</p>}
            </div>
            {o.value === value && <Check size={17} strokeWidth={2.7} aria-hidden />}
          </div>
        ))}
      </div>
      {!visible.length && (
        <p className="choice-empty" role="status">
          {zh ? '没有匹配的选项' : 'No matches'}
        </p>
      )}
    </dialog>
  )
}
