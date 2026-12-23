'use client'
import { type KeyboardEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, ChevronLeft, ChevronRight, Globe2, X } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { Button, Dialog, Segments, Tool } from './ui'
import { calendarDays, campusZone, fields, moments, shiftDay, systemZone, validDay } from './dates'
import './dates.css'

type FieldProps = { label: string; value: string; onChange: (iso: string) => void }
function Month({ day, setDay, zone }: { day: string; setDay: (value: string) => void; zone: string }) {
  const zh = useLang().lang === 'zh'
  const today = fields(new Date(), zone).day
  const current = validDay(day) ? day : today
  const [cursor, setCursor] = useState(current)
  const grid = useRef<HTMLDivElement>(null)
  const focus = useRef(false)
  const [before, setBefore] = useState(current)
  if (before !== current) {
    setBefore(current)
    setCursor(current)
  }
  const month = cursor.slice(0, 7)
  const title = new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-AU', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(month + '-01T00:00:00Z'))
  useLayoutEffect(() => {
    if (!focus.current) return
    grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true })
    focus.current = false
  }, [cursor])
  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    const jumps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    const delta = jumps[event.key]
    const shift = event.key === 'PageUp' ? -1 : event.key === 'PageDown' ? 1 : 0
    if (!delta && !shift) return
    event.preventDefault()
    focus.current = true
    setCursor(shiftDay(cursor, delta || 0, shift))
  }
  return (
    <div className="date-grid">
      <div className="spread date-browse">
        <Tool label={zh ? '上个月' : 'Previous month'} onClick={() => setCursor(shiftDay(cursor, 0, -1))}>
          <ChevronLeft size={18} />
        </Tool>
        <b aria-live="polite">{title}</b>
        <Tool label={zh ? '下个月' : 'Next month'} onClick={() => setCursor(shiftDay(cursor, 0, 1))}>
          <ChevronRight size={18} />
        </Tool>
      </div>
      <div className="date-cells" role="group" aria-label={title} ref={grid} onKeyDown={keyboard}>
        {(zh ? ['一', '二', '三', '四', '五', '六', '日'] : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']).map(
          (n) => (
            <span aria-hidden key={n}>
              {n}
            </span>
          ),
        )}
        {calendarDays(month).map((date, i) =>
          date ? (
            <button
              type="button"
              key={date}
              aria-label={date}
              aria-pressed={day === date}
              aria-current={date === today ? 'date' : undefined}
              tabIndex={date === cursor ? 0 : -1}
              onClick={() => {
                setCursor(date)
                setDay(date)
              }}
            >
              {Number(date.slice(-2))}
            </button>
          ) : (
            <span key={i} />
          ),
        )}
      </div>
    </div>
  )
}

function DateSheet({ label, value, onChange, close }: FieldProps & { close: () => void }) {
  const zh = useLang().lang === 'zh'
  const local = systemZone()
  const [zone, setZone] = useState(local)
  const [initial] = useState(() => fields(value ? new Date(value) : new Date(), local))
  const [day, setDay] = useState(initial.day)
  const [clock, setClock] = useState(value ? initial.clock : '09:00')
  const [picked, select] = useState(value ? new Date(value).toISOString().slice(0, 16) : '')
  const options = moments(day, clock, zone)
  const selected =
    options.length === 1 ? options[0] : options.find((o) => o.iso.startsWith(picked) && !!picked)
  function switchZone(next: string) {
    if (selected) {
      const date = fields(new Date(selected.iso), next)
      setDay(date.day)
      setClock(date.clock)
      select(selected.iso.slice(0, 16))
    }
    setZone(next)
  }
  const other = zone === local ? campusZone : local
  const comparison = selected ? fields(new Date(selected.iso), other) : null
  const problem = !validDay(day)
    ? zh
      ? '请输入有效日期，如 2027-03-14。'
      : 'Enter a valid date, such as 2027-03-14.'
    : !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)
      ? zh
        ? '请使用 24 小时制，如 09:30。'
        : 'Use a 24-hour time, such as 09:30.'
      : !options.length
        ? zh
          ? '夏令时切换时跳过了这个时刻，请换一个时间。'
          : 'This time is skipped by daylight saving. Choose another time.'
        : null
  return (
    <Dialog title={label} onClose={close} width={416} className="date-sheet">
      <div
        className="date-editor"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
            e.preventDefault()
            if (selected) onChange(selected.iso)
          }
        }}
      >
        <div className="spread date-zones">
          {local !== campusZone ? (
            <Segments<string>
              label={zh ? '输入时区' : 'Input time zone'}
              value={zone}
              onChange={switchZone}
              options={[
                [local, zh ? '本地' : 'Local'],
                [campusZone, zh ? '悉尼' : 'Sydney'],
              ]}
            />
          ) : (
            <span className="fine">{zone}</span>
          )}
          <button className="action-link" type="button" onClick={() => setDay(fields(new Date(), zone).day)}>
            {zh ? '今天' : 'Today'}
          </button>
        </div>
        <Month day={day} setDay={setDay} zone={zone} />
        <div className="date-numbers">
          <label>
            {zh ? '日期' : 'Date'}
            <input
              type="text"
              aria-label={zh ? '日期' : 'Date'}
              autoComplete="off"
              placeholder="YYYY-MM-DD"
              value={day}
              onChange={(e) => setDay(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <label>
            {zh ? '时间' : 'Time'}
            <input
              type="text"
              aria-label={zh ? '时间' : 'Time'}
              autoComplete="off"
              placeholder="HH:MM"
              value={clock}
              onChange={(e) => setClock(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
        </div>
        {options.length > 1 && (
          <div className="stack">
            <p className="fine">
              {zh ? '这个时刻出现两次，请确认时区偏移。' : 'This time occurs twice. Choose the UTC offset.'}
            </p>
            <Segments<string>
              label={zh ? '时区偏移' : 'UTC offset'}
              value={selected?.iso.slice(0, 16) ?? ''}
              onChange={select}
              options={options.map((o) => [o.iso.slice(0, 16), o.label])}
            />
          </div>
        )}
        <div className="zone-note fine" role="status">
          <Globe2 size={15} />
          {problem ?? (
            <span>
              {zone}
              {comparison && local !== campusZone && (
                <>
                  <br />
                  {zone === local ? (zh ? '悉尼' : 'Sydney') : zh ? '本地' : 'Local'} · {comparison.day}{' '}
                  {comparison.clock}
                </>
              )}
            </span>
          )}
        </div>
        <div className="sheet-actions">
          <Button onClick={close}>{zh ? '取消' : 'Cancel'}</Button>
          <Button className="primary" onClick={() => selected && onChange(selected.iso)} disabled={!selected}>
            {zh ? '确定' : 'Done'}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

export function DateTimeField({ label, value, onChange }: FieldProps) {
  const { lang } = useLang()
  const zh = lang === 'zh'
  const [open, show] = useState(false)
  const id = useId()
  const valid = value && Number.isFinite(Date.parse(value)) ? value : ''
  const local = systemZone()
  const date = valid ? fields(new Date(valid), local) : null
  const campus = valid && local !== campusZone ? fields(new Date(valid), campusZone) : null
  return (
    <div className="field date-field">
      <span id={id}>{label}</span>
      <div className="date-field-control">
        <button
          className="date-trigger"
          type="button"
          aria-labelledby={id}
          aria-describedby={id + '-value'}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => show(true)}
        >
          <CalendarDays size={18} />
          <span id={id + '-value'}>
            {date ? date.day + '  ' + date.clock : zh ? '选择日期和时间' : 'Choose date and time'}
          </span>
        </button>
        {date && (
          <Tool label={(zh ? '清除' : 'Clear ') + label} onClick={() => onChange('')}>
            <X size={16} />
          </Tool>
        )}
      </div>
      {date && (
        <span className="fine">
          {local}
          {campus &&
            ' · ' +
              (zh ? '悉尼 ' : 'Sydney ') +
              (campus.day !== date.day ? campus.day + ' ' : '') +
              campus.clock}
        </span>
      )}
      {open &&
        createPortal(
          <DateSheet
            label={label}
            value={valid}
            onChange={(v) => {
              onChange(v)
              show(false)
            }}
            close={() => show(false)}
          />,
          document.body,
        )}
    </div>
  )
}
