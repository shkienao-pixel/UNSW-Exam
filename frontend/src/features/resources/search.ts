import type { Artifact, Course, DocType } from '@/lib/types'
import { courseTitle } from '@/lib/course-names'
import { teachingWeek } from '@/lib/studyWeek'
import { categoryName, categories, materialWeek } from './files'

export type Query = {
  query: string
  week: number
  category: DocType | 'all'
  access: 'ready' | 'locked' | 'all'
}
export function searchCollection(
  files: Artifact[],
  course: Course,
  { query, week, category, access }: Query,
) {
  const normalize = (text: string) =>
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s_\-·./]+/g, '')
  const parsed = teachingWeek(query)
  const keywords = parsed.query.trim().split(/\s+/).map(normalize).filter(Boolean)
  const common = normalize(course.code + ' ' + courseTitle(course) + ' ' + course.name)
  return files.filter((file) => {
    const number = materialWeek(file)
    if (
      file.course_id !== course.id ||
      (category !== 'all' && file.doc_type !== category) ||
      (week && number !== week) ||
      (parsed.weeks.size > 0 && !parsed.weeks.has(number))
    )
      return false
    if ((access === 'ready' && file.is_locked) || (access === 'locked' && !file.is_locked)) return false
    if (!keywords.length) return true
    const weekName = number ? ' 第' + number + '周 Week' + number + ' W' + number : ''
    const tags = [
      file.file_name,
      file.file_type,
      categoryName(file.doc_type, 'en'),
      categoryName(file.doc_type, 'zh'),
      weekName,
    ].join(' ')
    const key = common + normalize(tags)
    return keywords.every((word) => key.includes(word))
  })
}

// Remember the library in this tab only. Do not expose a student's query in a shared URL.
const blank: Query = { query: '', week: 0, category: 'all', access: 'all' }
export function readSearch(key: string): Query {
  try {
    const last = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (
      last &&
      typeof last.query === 'string' &&
      /^\d{1,2}$/.test(String(last.week)) &&
      Number.isInteger(last.week) &&
      (last.category === 'all' || categories.includes(last.category)) &&
      ['all', 'locked', 'ready'].includes(last.access)
    )
      return last
  } catch {}
  return blank
}
export function saveSearch(key: string, query: Query) {
  try {
    if (!query.query && !query.week && query.category === 'all' && query.access === 'all')
      sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify(query))
  } catch {}
}
