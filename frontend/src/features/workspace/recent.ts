import { FEATURES, courseUrl, type FeatureView } from '@/lib/navigation'
import type { Course } from '@/lib/types'
import { draftKey, hasDraft, type PaperId } from '@/features/exams/draft'

export type Recent = { courseId: string; view: FeatureView; mode?: 'past' | 'mock' | 'practice' | 'outline' }
export type Position = {
  output: number
  index: number
  total: number
  subset?: number[]
  marks?: Record<number, boolean>
}
export function roundLength(deck: Position) {
  return deck.subset?.length ?? deck.total
}
type Place = 'last' | 'deck' | 'paper'
function storageKey(key: Place, user: string, courseId?: string) {
  return 'exam:continue:v1:' + JSON.stringify([key, user, courseId ?? null])
}
function read(key: Place, user: string, courseId?: string) {
  try {
    const storage = key === 'paper' ? sessionStorage : localStorage
    return JSON.parse(storage.getItem(storageKey(key, user, courseId)) || 'null')
  } catch {
    return null
  }
}
function save(key: Place, user: string, value: unknown, courseId?: string) {
  if (!user) return
  try {
    const storage = key === 'paper' ? sessionStorage : localStorage
    const name = storageKey(key, user, courseId)
    if (value == null) storage.removeItem(name)
    else storage.setItem(name, JSON.stringify(value))
  } catch {
    /* Private browsing or quota can disable bookmarks. Study still works. */
  }
}
// Only carry the module and supported tab. Paper IDs, file IDs and generation scopes belong to one course.
export function studyPlace(courseId: string, view: FeatureView, mode: string | null): Recent {
  if (view === 'quiz') return { courseId, view, mode: mode === 'practice' || mode === 'mock' ? mode : 'past' }
  if (view === 'course-summary' && mode === 'outline') return { courseId, view, mode }
  return { courseId, view }
}
export function keepView(user: string, courseId: string, view: FeatureView, mode: string | null) {
  save('last', user, studyPlace(courseId, view, mode))
}
export function lastView(user: string, courses: Course[]): Recent | null {
  const value = read('last', user)
  if (!value || !courses.some((c) => c.id === value.courseId) || !FEATURES.some((f) => f.view === value.view))
    return null
  return studyPlace(value.courseId, value.view, value.mode)
}
export function keepDeck(user: string, courseId: string, position: Position) {
  save('deck', user, position.index >= roundLength(position) ? null : position, courseId)
}
export function lastDeck(user: string, courseId: string): Position | null {
  const value = read('deck', user, courseId)
  if (
    !value ||
    ![value.output, value.index, value.total].every(Number.isSafeInteger) ||
    value.output < 1 ||
    value.index < 0 ||
    value.index >= value.total
  )
    return null
  const { output, index, total, subset, marks } = value
  if (
    subset != null &&
    (!Array.isArray(subset) ||
      !subset.length ||
      index >= subset.length ||
      subset.length > total ||
      subset.some((n, i) => !Number.isSafeInteger(n) || n < 0 || n >= total || (i > 0 && n <= subset[i - 1])))
  )
    return null
  const size = subset?.length ?? total
  if (
    marks != null &&
    (typeof marks !== 'object' ||
      Array.isArray(marks) ||
      Object.entries(marks).some(
        ([position, passed]) =>
          typeof passed !== 'boolean' || !/^(0|[1-9]\d*)$/.test(position) || Number(position) >= size,
      ))
  )
    return null
  return { output, index, total, subset, marks }
}
export function keepPaper(user: string, courseId: string, id: PaperId) {
  save('paper', user, id, courseId)
}
export function lastPaper(user: string, courseId: string, mode?: Recent['mode']): PaperId | null {
  const id = read('paper', user, courseId)
  if (
    mode === 'practice' ||
    !(mode === 'mock' ? typeof id === 'string' && id.length > 0 : Number.isSafeInteger(id) && id > 0)
  )
    return null
  return hasDraft(draftKey(user, courseId, id)) ? id : null
}
export function continueLink(place: Recent, paper: PaperId | null) {
  const url = courseUrl(place.courseId, place.view)
  if (place.view === 'course-summary' && place.mode === 'outline') return url + '&mode=outline'
  if (place.view !== 'quiz') return url
  return (
    url +
    (place.mode === 'mock' || place.mode === 'practice' ? '&mode=' + place.mode : '') +
    (paper !== null ? '&resume=' + encodeURIComponent(String(paper)) : '')
  )
}
