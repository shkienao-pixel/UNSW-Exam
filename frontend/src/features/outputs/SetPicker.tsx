'use client'

import { useMemo } from 'react'
import { History, Layers3, ListChecks } from 'lucide-react'
import { Picker } from '@/design/Picker'
import { useLang } from '@/lib/i18n'
import type { Output } from '@/lib/types'

function summary(content: string | null) {
  if (!content) return
  try {
    const data = JSON.parse(content)
    const list = Array.isArray(data) ? data : data.questions
    if (!Array.isArray(list) || !list.length) return
    const first = list[0]?.front ?? list[0]?.question
    return { count: list.length, first: typeof first === 'string' ? first.slice(0, 150) : undefined }
  } catch {
    return
  }
}

export function SetPicker({
  items,
  current,
  select,
  deck,
}: {
  items: Output[]
  current: number
  select: (id: number) => void
  deck: boolean
}) {
  const zh = useLang().lang === 'zh'
  const options = useMemo(() => {
    const format = new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-AU', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    const year = new Date().getFullYear()
    return items.map((item, i) => {
      const date = new Date(item.created_at)
      const info = summary(item.content)
      const tag = zh ? '第 ' + (items.length - i) + ' 组' : 'Set ' + (items.length - i)
      return {
        value: item.id,
        label:
          tag +
          (info ? ' · ' + info.count + (deck ? (zh ? ' 张' : ' cards') : zh ? ' 题' : ' questions') : ''),
        detail: info?.first,
        meta: Number.isFinite(date.getTime())
          ? (date.getFullYear() === year ? '' : date.getFullYear() + ' · ') + format.format(date)
          : '',
        icon: deck ? <Layers3 size={19} /> : <ListChecks size={19} />,
      }
    })
  }, [items, zh, deck])
  const pos = items.length - items.findIndex((item) => item.id === current)
  return (
    <Picker<number>
      wide
      align="end"
      className="output-history"
      value={current}
      options={options}
      label={zh ? '历史记录' : 'History'}
      title={deck ? (zh ? '闪卡记录' : 'Flashcard sets') : zh ? '练习记录' : 'Practice sets'}
      icon={<History size={17} aria-hidden />}
      trigger={zh ? '第 ' + pos + ' 组' : 'Set ' + pos}
      onChange={select}
    />
  )
}
