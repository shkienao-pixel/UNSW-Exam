import { courseUrl } from '@/lib/navigation'
import { teachingWeek } from '@/lib/studyWeek'
import type { PlannerDay, PlannerPlan } from '@/lib/types'

export type TaskType = 'kp' | 'paper'
export function setCompletion(plan: PlannerPlan, kind: TaskType, id: string, done: boolean): PlannerPlan {
  const key = kind === 'kp' ? 'knowledge_points' : 'papers'
  let changed = false
  const change = <T extends Pick<PlannerDay, 'knowledge_points' | 'papers'>>(day: T): T => {
    if (!day[key].some((item) => item.id === id && item.done !== done)) return day
    changed = true
    return { ...day, [key]: day[key].map((item) => (item.id === id ? { ...item, done } : item)) }
  }
  const days = plan.days.map(change)
  const completed = plan.completed && change(plan.completed)
  if (!changed) return plan
  const counter = kind === 'kp' ? 'done_kp' : 'done_paper'
  const total = kind === 'kp' ? plan.stats.total_kp : plan.stats.total_paper
  return {
    ...plan,
    days,
    ...(completed ? { completed } : {}),
    stats: { ...plan.stats, [counter]: Math.max(0, Math.min(total, plan.stats[counter] + (done ? 1 : -1))) },
  }
}

export function dayStats(day: Pick<PlannerDay, 'knowledge_points' | 'papers'>) {
  const items = [...day.knowledge_points, ...day.papers]
  const done = items.filter((i) => i.done).length
  return { total: items.length, done, complete: items.length > 0 && items.length === done }
}

export function dayLabel(date: string, zh: boolean, full = false) {
  return new Date(date.slice(0, 10) + 'T00:00:00').toLocaleDateString(zh ? 'zh-CN' : 'en-AU', {
    year: full ? 'numeric' : undefined,
    month: 'short',
    day: 'numeric',
    weekday: 'short',
  })
}

// Blueprint IDs are task IDs. They do not identify a purchased paper or an artifact.
export function taskDestination(
  course: string,
  kind: TaskType,
  title: string,
  topic: string | undefined,
  zh: boolean,
) {
  if (kind === 'paper') {
    if (/模拟|模擬|\bmock\b/i.test(title))
      return { href: courseUrl(course, 'quiz') + '&mode=mock', label: zh ? '模拟试卷' : 'Mock exams' }
    return { href: courseUrl(course, 'quiz'), label: zh ? '试卷列表' : 'Papers' }
  }
  const week = teachingWeek(topic || '').week || teachingWeek(title).week
  if (week)
    return {
      href: courseUrl(course, 'resources') + '&from=planner&week=' + week,
      label: zh ? '第 ' + week + ' 周资料' : 'Week ' + week + ' files',
    }
  if (/错题|錯題|\bmistakes\b/i.test(title))
    return { href: courseUrl(course, 'notes-and-mistakes'), label: zh ? '错题本' : 'Mistakes' }
  return { href: courseUrl(course, 'resources') + '&from=planner', label: zh ? '课程资料' : 'Materials' }
}
