import { asContent, detectFormat, record, text } from '@/features/knowledge/document'
import { ApiError } from '@/lib/http/client'
import { idPart, type AdminClient } from './api'
type ObjectData = Record<string, unknown>
export type Kind = 'summary' | 'outline' | 'blueprint'
export type Status = 'draft' | 'published' | 'hidden' | 'not_generated'
export interface Publication {
  status: Status
  content_json: ObjectData
  updated_at: string | null
}
interface BlueprintResult {
  blueprint: ObjectData
  updated_at: string | null
}
export const emptyPublication: Publication = { status: 'not_generated', content_json: {}, updated_at: null }
export const template = JSON.stringify(
  {
    knowledge_points: [
      { id: 'kp_1', title: '卷积神经网络基础', topic: 'CNN' },
      { id: 'kp_2', title: '反向传播算法', topic: 'Backprop' },
    ],
    papers: [
      { id: 'paper_1', title: '2023 Final Exam' },
      { id: 'paper_2', title: '2022 Final Exam' },
    ],
  },
  null,
  2,
)
function blueprintRow(row: BlueprintResult): Publication {
  if (!row.blueprint) throw new Error('Missing blueprint')
  return { status: 'published', content_json: row.blueprint, updated_at: row.updated_at }
}
export function publishingAPI(client: AdminClient, course: string, kind: Kind) {
  const id = idPart(course)
  const path = '/courses/' + id + '/course-content/' + kind
  const plan = '/admin/planner/' + id
  return {
    async load(): Promise<Publication> {
      if (kind !== 'blueprint') return client.get<Publication>(path + '/admin')
      try {
        return blueprintRow(await client.get<BlueprintResult>(plan))
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return emptyPublication
        throw e
      }
    },
    async save(content_json?: ObjectData, status?: Exclude<Status, 'not_generated'>): Promise<Publication> {
      if (kind === 'blueprint')
        return blueprintRow(await client.put<BlueprintResult>(plan, { blueprint: content_json }))
      return client.put<Publication>(path + '/admin', { content_json, status })
    },
    refine: (context: string) => client.post<Publication>(path + '/refine', { context }),
    remove: () => client.remove(plan),
  }
}
export function sourceText(row: Publication) {
  const raw = row.content_json
  if (!raw || Object.keys(raw).length === 0) return ''
  if (raw.format !== 'summary_v1' && typeof raw.content === 'string') return raw.content
  if (typeof raw.markdown === 'string') return raw.markdown
  return JSON.stringify(raw, null, 2)
}
interface Item {
  id: string
  title: string
  topic?: string
}
export function blueprintItems(input: ObjectData, key: 'knowledge_points' | 'papers') {
  const rows = input[key]
  return (Array.isArray(rows) ? rows : []) as Item[]
}
function validatePlan(data: ObjectData, zh: boolean) {
  if (!('knowledge_points' in data || 'papers' in data))
    throw new Error(
      zh ? '请提供 knowledge_points 或 papers 数组。' : 'Provide a knowledge_points or papers array.',
    )
  for (const key of ['knowledge_points', 'papers'] as const) {
    if (!(key in data)) continue
    if (!Array.isArray(data[key])) throw new Error(key + (zh ? ' 必须是数组。' : ' must be an array.'))
    const seen = new Set<string>()
    for (const [i, item] of blueprintItems(data, key).entries()) {
      if (
        !text(item?.id) ||
        !text(item?.title) ||
        seen.has(item.id) ||
        ('topic' in item && item.topic != null && typeof item.topic !== 'string')
      ) {
        throw new Error(
          key +
            '[' +
            i +
            '] ' +
            (zh ? '需要唯一的 id、标题和有效的主题。' : 'needs a unique id, a title and a valid topic.'),
        )
      }
      seen.add(item.id)
    }
  }
  return data
}
export function parseDraft(input: string, kind: Kind, zh: boolean) {
  const format = kind === 'blueprint' ? 'json' : detectFormat(input)
  const result: { data?: ObjectData; error: string; format: string } = { format, error: '' }
  if (!input.trim()) return result
  try {
    if (kind === 'blueprint') result.data = validatePlan(record(JSON.parse(input)), zh)
    else if (format === 'json' || format === 'summary_v1') {
      const raw = JSON.parse(input)
      const obj = record(raw)
      if (format === 'summary_v1' && !Array.isArray(obj.sections))
        throw new Error(
          zh ? '结构化摘要需要 sections 数组。' : 'A summary_v1 document needs a sections array.',
        )
      result.data =
        format === 'summary_v1' || (obj.format && obj.content !== undefined)
          ? obj
          : { format: 'json', content: input }
      result.format = asContent(result.data).format
    } else result.data = { format, content: input }
  } catch (e) {
    result.error =
      e instanceof SyntaxError ? (zh ? '请检查 JSON 格式。' : 'Check the JSON syntax.') : (e as Error).message
  }
  return result
}
