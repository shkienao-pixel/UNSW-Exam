import { teachingWeek } from '@/lib/studyWeek'
import type { Artifact, DocType, AskSource } from '@/lib/types'
import type { Lang } from '@/lib/i18n'
import { DOC_TYPE_LABELS } from '@/lib/types'

export const acceptedFiles = '.pdf,.docx,.doc,.py,.txt,.ipynb'
export const categories = Object.keys(DOC_TYPE_LABELS) as DocType[]
const labels: Record<DocType, string> = {
  lecture: 'Lecture',
  tutorial: 'Tutorial / Lab',
  revision: 'Revision',
  past_exam: 'Past paper',
  assignment: 'Assignment',
  other: 'Other',
}
export function categoryName(key: DocType, lang: Lang) {
  return (lang === 'zh' ? DOC_TYPE_LABELS : labels)[key] ?? key
}

export function materialWeek(file: Pick<Artifact, 'file_name' | 'week'>) {
  return file.week ?? teachingWeek(file.file_name).week
}

export function filterFiles(items: Artifact[], category: DocType | 'all', query: string) {
  const q = query.trim().toLowerCase()
  return items.filter(
    (file) =>
      (category === 'all' || file.doc_type === category) &&
      [file.file_name, categoryName(file.doc_type, 'en'), categoryName(file.doc_type, 'zh')].some((text) =>
        text?.toLowerCase().includes(q),
      ),
  )
}

export function fileUrl(value: string | null | undefined) {
  if (!value) return
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href
  } catch {
    return
  }
}

export function signedStorage(value: string | null | undefined) {
  const url = fileUrl(value)
  return !!(url && new URL(url).pathname.includes('/storage/v1/object/sign/'))
}
export function materialRoute(courseId: string, id: number) {
  if (!/^[a-zA-Z0-9_-]+$/.test(courseId) || !Number.isSafeInteger(id) || id < 1) return
  return '/files/' + courseId + '/' + id
}
export type SavedSource = AskSource & { renew?: boolean }
export function citationPage(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 9999
    ? value
    : undefined
}

export function pdfLink(url: string | undefined, page?: number) {
  const safe = fileUrl(url)
  const n = citationPage(page)
  if (!safe || !n) return safe
  const target = new URL(safe)
  target.hash = 'page=' + n
  return target.href
}

export function sourceLink(courseId: string, source: SavedSource, page?: number) {
  const n = /\.pdf$/i.test(source.file_name) ? citationPage(page) : undefined
  if (source.renew || signedStorage(source.storage_url)) {
    const route = materialRoute(courseId, source.artifact_id)
    return route && n ? route + '?page=' + n : route
  }
  return pdfLink(source.storage_url, n)
}
export function materialLink(file: Artifact) {
  if (file.is_locked) return
  return signedStorage(file.storage_url) || (!file.storage_url && file.storage_path)
    ? materialRoute(file.course_id, file.id)
    : fileUrl(file.storage_url)
}

export function mergeFiles(rows: Artifact[], incoming: Artifact[]) {
  return Array.from(new Map([...incoming, ...rows].map((f) => [f.id, f])).values())
}
