'use client'
import { CalendarDays } from 'lucide-react'
import { materialWeek } from './files'
import { Picker } from '@/design/Picker'
import { useLang } from '@/lib/i18n'
import type { Artifact } from '@/lib/types'

export function WeekPicker({
  files,
  week,
  choose,
}: {
  files: Artifact[]
  week: number
  choose: (w: number) => void
}) {
  const zh = useLang().lang === 'zh'
  const weeks = Array.from(new Set(files.map(materialWeek).filter((w): w is number => !!w))).sort(
    (a, b) => a - b,
  )
  if (week && !weeks.includes(week)) weeks.push(week)
  return (
    <Picker<number>
      label={zh ? '资料周次' : 'Teaching week'}
      value={week}
      onChange={choose}
      icon={<CalendarDays size={16} />}
      options={[
        { value: 0, label: zh ? '全部周次' : 'All weeks' },
        ...weeks.map((w) => ({ value: w, label: zh ? '第 ' + w + ' 周' : 'Week ' + w })),
      ]}
    />
  )
}
