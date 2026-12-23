import type { DocType } from '@/lib/types'
import type { Material } from './api'
export type Bucket = 'w1_3' | 'w4_6' | 'w7_9' | 'review'
export function lectureBucket(name: string, week?: number | null): Bucket | null {
  if (!week && /review|revision|recap|final|exam|复习|考前/i.test(name)) return 'review'
  const n =
    week ??
    Number(
      name.match(/(?:^|[^a-z0-9])(?:wk|week|w)\s*[-_ ]?(\d{1,2})(?:[^a-z0-9]|$)/i)?.[1] ??
        name.match(/(?:第)?\s*(\d{1,2})\s*周/)?.[1],
    )
  if (!Number.isFinite(n) || n < 1) return null
  return n <= 3 ? 'w1_3' : n <= 6 ? 'w4_6' : n <= 9 ? 'w7_9' : 'review'
}
export function filterMaterials(
  rows: Material[],
  query: string,
  category: 'all' | DocType,
  bucket: 'all' | Bucket,
) {
  const needle = query.trim().toLowerCase()
  return rows.filter(
    (r) =>
      (category === 'all' || r.doc_type === category) &&
      (category !== 'lecture' || bucket === 'all' || lectureBucket(r.file_name, r.week) === bucket) &&
      r.file_name.toLowerCase().includes(needle),
  )
}
