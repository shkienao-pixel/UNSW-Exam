'use client'
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Maximize2, Minimize2, Minus, X } from 'lucide-react'
import { Tool } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { fit, stored, persist, type Placement, type WindowKind } from './placement'
import './windows.css'

let layer = 65
function smallScreen() {
  return window.matchMedia('(max-width:760px)').matches
}
interface Gesture {
  pointerId: number
  latest: Placement
  x: number
  y: number
  initial: Placement
  mode: 'move' | 'width' | 'height' | 'both'
}
interface Props {
  kind: WindowKind
  children: ReactNode
  title: string
  actions?: ReactNode
  icon: ReactNode
  close: () => void
  minimize?: () => void
  busy?: boolean
}
export function ToolWindow({ kind, children, title, actions, icon, close, minimize, busy }: Props) {
  const zh = useLang().lang === 'zh'
  const [frame, set] = useState(() => stored(kind))
  const [large, maximize] = useState(false)
  const [small, compact] = useState(smallScreen)
  const panel = useRef<HTMLElement>(null)
  const drag = useRef<Gesture | null>(null)
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  }, [close])
  useEffect(() => {
    const el = panel.current!
    const anchor = document.activeElement
    const viewport = window.visualViewport
    const page = document.querySelector<HTMLElement>('.study-shell')
    function resize() {
      const mobile = smallScreen()
      compact(mobile)
      el.style.setProperty('--tool-height', (viewport?.height ?? innerHeight) + 'px')
      el.style.setProperty('--tool-top', (viewport?.offsetTop ?? 0) + 'px')
      if (page) page.inert = mobile
      if (!mobile) set((f) => fit(f, innerWidth, innerHeight))
    }
    resize()
    window.addEventListener('resize', resize)
    viewport?.addEventListener('resize', resize)
    viewport?.addEventListener('scroll', resize)
    el.style.zIndex = String(++layer)
    el.focus({ preventScroll: true })
    return () => {
      window.removeEventListener('resize', resize)
      viewport?.removeEventListener('resize', resize)
      viewport?.removeEventListener('scroll', resize)
      if (page) page.inert = false
      if (anchor instanceof HTMLElement && anchor.isConnected) anchor.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = panel.current
      if (!el || e.key !== 'Escape' || e.defaultPrevented || busy || document.querySelector('dialog[open]'))
        return
      const windows = Array.from(document.querySelectorAll<HTMLElement>('.study-window'))
      if (windows.some((win) => Number(win.style.zIndex) > Number(el.style.zIndex))) return
      e.preventDefault()
      closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy])
  function gesture(mode: Gesture['mode']) {
    return (e: PointerEvent<HTMLElement>) => {
      if (
        large ||
        small ||
        drag.current ||
        e.button !== 0 ||
        (e.target as Element).closest('button,select,a,input')
      )
        return
      drag.current = {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        initial: frame,
        latest: frame,
        mode,
      }
      e.currentTarget.setPointerCapture(e.pointerId)
    }
  }
  function move(e: PointerEvent) {
    const active = drag.current
    if (!active || e.pointerId !== active.pointerId) return
    const { initial, mode, x, y } = active
    const dx = e.clientX - x,
      dy = e.clientY - y
    const next =
      mode === 'move'
        ? { ...initial, x: initial.x + dx, y: initial.y + dy }
        : {
            ...initial,
            w: Math.min(innerWidth - initial.x - 10, initial.w + (mode === 'height' ? 0 : dx)),
            h: Math.min(innerHeight - initial.y - 10, initial.h + (mode === 'width' ? 0 : dy)),
          }
    active.latest = fit(next, innerWidth, innerHeight)
    set(active.latest)
  }
  function finish(e: PointerEvent) {
    const active = drag.current
    if (!active || active.pointerId !== e.pointerId) return
    // A browser may coalesce the last move. React can also defer that render until
    // after pointerup. Cancellation and lost capture have no reliable coordinates.
    if (e.type === 'pointerup') move(e)
    drag.current = null
    persist(kind, active.latest)
  }
  function raise() {
    if (panel.current && Number(panel.current.style.zIndex) < layer)
      panel.current.style.zIndex = String(++layer)
  }
  return createPortal(
    <section
      ref={panel}
      role="dialog"
      tabIndex={-1}
      aria-label={title}
      aria-modal={small}
      className={'study-window ' + kind + '-window' + (large ? ' maximized' : '')}
      style={small || large ? undefined : { width: frame.w, height: frame.h, left: frame.x, top: frame.y }}
      onPointerDownCapture={raise}
      onFocusCapture={raise}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
    >
      <div
        className="window-bar"
        onPointerDown={gesture('move')}
        onDoubleClick={(e) => {
          if (!small && !(e.target as Element).closest('button')) maximize(!large)
        }}
      >
        <div>
          {icon}
          <h2>{title}</h2>
        </div>
        {actions}
        {minimize && (
          <Tool label={zh ? '最小化' : 'Minimize'} onClick={minimize}>
            <Minus size={17} />
          </Tool>
        )}
        {!small && (
          <Tool
            label={large ? (zh ? '还原' : 'Restore') : zh ? '放大' : 'Maximize'}
            onClick={() => maximize(!large)}
          >
            {large ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </Tool>
        )}
        <Tool label={zh ? '关闭' : 'Close'} onClick={close} disabled={busy}>
          <X size={18} />
        </Tool>
      </div>
      {children}
      {!small &&
        !large &&
        (['width', 'height', 'both'] as const).map((mode) => (
          <span key={mode} className={'window-resize ' + mode} onPointerDown={gesture(mode)} />
        ))}
    </section>,
    document.body,
  )
}
