import { pairText } from '@/features/bilingual/parts'
import type { Lang } from '@/lib/i18n'
import type { SummaryKeyTerm } from '@/lib/types'

export type Format = 'markdown' | 'html' | 'json' | 'summary_v1'
export type ReadingMode = Lang | 'both'
type Fields = Record<string, unknown>
export const record = (value: unknown): Fields =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {}
const array = (value: unknown) => (Array.isArray(value) ? (value as unknown[]) : [])
export const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const strings = (value: unknown) =>
  typeof value === 'string' ? [value] : array(value).map(text).filter(Boolean)
const names = ['title', 'heading', 'name', 'course_name']
const descriptions = ['overview', 'summary', 'description', 'body', 'content']
const groupKeys = ['weeks', 'chapters', 'modules', 'sections', 'units', 'topics']
const pointKeys = ['key_points', 'points', 'items', 'content', 'concepts']
function keys(fields: string[], lang: Lang) {
  return [lang, '', lang === 'zh' ? 'en' : 'zh'].flatMap((suffix) =>
    fields.map((name) => (suffix ? name + '_' + suffix : name)),
  )
}
function localized(obj: Fields, fields: string[], lang: ReadingMode): string {
  if (lang === 'both') {
    const en = localized(obj, fields, 'en')
    const zh = localized(obj, fields, 'zh')
    if (!en || !zh || en === zh) return en || zh
    if (fields === names || fields.includes('term')) return en + ' · ' + zh
    return pairText(en, zh)
  }
  for (const key of keys(fields, lang)) if (text(obj[key])) return text(obj[key])
  return ''
}
function list(obj: Fields, fields: string[], lang: ReadingMode): string[] {
  if (lang === 'both') {
    const en = list(obj, fields, 'en')
    const zh = list(obj, fields, 'zh')
    // Keep a full list intact if the two published editions differ in length.
    if (en.length !== zh.length) return [pairText(en.join('\n\n'), zh.join('\n\n'))]
    return en.map((text, i) => (text === zh[i] ? text : pairText(text, zh[i])))
  }
  for (const key of keys(fields, lang)) {
    const items = strings(obj[key])
    if (items.length) return items
  }
  return []
}

export function detectFormat(content: string): Format {
  const start = content.trim()
  if (/^[\[{]/.test(start)) {
    try {
      return JSON.parse(start)?.format === 'summary_v1' ? 'summary_v1' : 'json'
    } catch {
      return 'json'
    }
  }
  return /^<(?:!doctype|html|head|body|section|article|div|p|h[1-6]|table|ul|ol|style|details)\b/i.test(start)
    ? 'html'
    : 'markdown'
}
export function asContent(raw: unknown): { format: Format; value: unknown } {
  const obj = record(raw)
  if (obj.format === 'summary_v1' && Array.isArray(obj.sections)) return { format: 'summary_v1', value: raw }
  if (typeof raw === 'string') return asContent({ format: detectFormat(raw), content: raw })
  if (obj.format === 'html') return { format: 'html', value: text(obj.content) }
  if (obj.format === 'json' || obj.format === 'summary_v1') {
    const value = obj.content ?? raw
    if (typeof value !== 'string') return { format: 'json', value }
    try {
      const parsed = JSON.parse(value)
      return { format: record(parsed).format === 'summary_v1' ? 'summary_v1' : 'json', value: parsed }
    } catch {
      return { format: 'markdown', value: '~~~json\n' + value + '\n~~~' }
    }
  }
  if (obj.markdown || obj.format === 'markdown' || (!obj.format && typeof obj.content === 'string'))
    return { format: 'markdown', value: text(obj.markdown ?? obj.content) }
  return { format: 'json', value: raw }
}

export interface Chapter {
  title: string
  label: string
  content: string
  weight?: 'high' | 'medium' | 'low'
  sections: { title: string; points: string[] }[]
  must: string[]
  avoid: string[]
  tips: string[]
  terms: SummaryKeyTerm[]
  formulas: string[]
}
export interface Guide {
  title: string
  overview: string
  chapters: Chapter[]
  recap: string
  questions: string[]
}

function chapter(input: unknown, index: number, lang: ReadingMode, weekly: boolean): Chapter {
  const obj = record(input)
  const head = record(obj.week_overview)
  const focus = record(obj.revision_focus)
  const label = weekly ? 'W' + String(obj.week ?? index + 1) : String(index + 1).padStart(2, '0')
  const title =
    localized(head, names, lang) ||
    localized(obj, names, lang) ||
    text(input) ||
    (lang === 'zh' ? '第 ' + (index + 1) + ' 节' : 'Section ' + (index + 1))
  const content = localized(head, descriptions, lang) || localized(obj, descriptions, lang)
  const sections: Chapter['sections'] = []
  for (const key of ['knowledge_modules', 'modules', 'topics', 'nodes', ...pointKeys]) {
    const rows = array(obj[key])
    if (!rows.length) continue
    const points = list(obj, [key], lang)
    if (points.length) sections.push({ title: '', points })
    for (const item of rows.filter((v) => v && typeof v === 'object')) {
      const nested = record(item)
      sections.push({
        title: localized(nested, names, lang),
        points: list(nested, [...pointKeys, 'summary', 'description', 'text'], lang),
      })
    }
    break
  }
  if (!sections.length) {
    const points = list(obj, ['key_points', 'points', 'items'], lang)
    if (points.length) sections.push({ title: '', points })
  }
  const weight = obj.exam_weight
  return {
    title,
    label,
    content,
    sections,
    weight: weight === 'high' || weight === 'medium' || weight === 'low' ? weight : undefined,
    must: list({ ...obj, ...focus }, ['must_know'], lang),
    avoid: list({ ...obj, ...focus }, ['common_mistakes'], lang),
    terms: array(obj.key_terms).flatMap((value) => {
      const item = record(value),
        term = localized(item, ['term', 'name'], lang)
      return term ? [{ term, definition: localized(item, ['definition', 'description'], lang) }] : []
    }),
    tips: list(obj, ['exam_tips'], lang),
    formulas: list(obj, ['formulas'], lang === 'both' ? 'en' : lang),
  }
}
export function guideOf(input: unknown, lang: ReadingMode): Guide {
  const obj = record(input)
  const course = { ...obj, ...record(obj.course) }
  const groupKey = groupKeys.find((key) => array(obj[key]).length > 0)
  let groups = groupKey ? array(obj[groupKey]) : array(input)
  if (!groups.length && keys(pointKeys, 'en').some((key) => obj[key])) groups = [input]
  return {
    title: localized(course, names, lang),
    overview: localized(course, ['overview', 'summary', 'description'], lang),
    chapters: groups.map((item, index) => chapter(item, index, lang, groupKey === 'weeks')),
    recap: localized(obj, ['quick_recap'], lang),
    questions: list(obj, ['likely_exam_questions'], lang),
  }
}
