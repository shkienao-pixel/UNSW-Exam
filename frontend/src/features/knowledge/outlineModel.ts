import type { OutlineNodeData as Node, ReviewNodeUpdate, ReviewNodeProgress, ReviewStatus } from '@/lib/types'
import { asContent, record, text } from './document'

type Row = { title: string; level: number; id?: string; translations?: Node['translations'] }
function titles(source: Record<string, unknown>, prefix = '') {
  const en = text(source.title_en)
  const zh = text(source.title_zh)
  return en && zh && en !== zh ? { en: prefix + en, zh: prefix + zh } : undefined
}
// Keep existing slugs and week IDs so users retain their saved progress.
function slug(title: string, index: number) {
  return (
    title
      .toLowerCase()
      .replace(/[^\w\u4e00-\u9fff\s-]/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 60) +
    '_' +
    index
  )
}
export function buildTree(rows: Row[]): Node[] {
  const roots: Node[] = [],
    stack: Node[] = []
  const used = new Set<string>()
  for (const [index, item] of rows.entries()) {
    const title = item.title.trim()
    if (!title) continue
    while (stack.length && stack[stack.length - 1].level >= item.level) stack.pop()
    const parent = stack.at(-1)
    let id = item.id || slug(title, index)
    while (used.has(id)) id += '_' + index
    used.add(id)
    const node: Node = { id, title, level: item.level, parent_id: parent?.id ?? null, children: [] }
    if (item.translations) node.translations = item.translations
    if (parent) parent.children.push(node)
    else roots.push(node)
    stack.push(node)
  }
  return roots
}

export function parseOutlineMarkdown(markdown: string) {
  const rows: Row[] = []
  const hasSections = /^##\s+/m.test(markdown)
  let fenced = false
  for (const line of markdown.split('\n')) {
    if (/^\s*(?:~~~|\x60\x60\x60)/.test(line)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    const heading = line.match(/^(#{1,6})\s+(.+)/)
    const bullet = line.match(/^(\s*)(?:[-*+]|\d+\.)\s+(?:\[[xX ]\]\s+)?(.+)/)
    const match = heading ?? bullet
    if (!match || (heading?.[1] === '#' && hasSections)) continue
    const title = match[2]
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/⭐/g, '')
      .trim()
    const level = heading ? Math.max(1, heading[1].length - (hasSections ? 1 : 0)) : match[1].length ? 3 : 2
    if (title) rows.push({ title, level })
  }
  return buildTree(rows)
}
export function flattenTree(nodes: Node[]): Node[] {
  return nodes.flatMap((node) => [node, ...flattenTree(node.children)])
}

export function outlineOf(input: unknown) {
  const { format, value } = asContent(input)
  if (format === 'markdown') return parseOutlineMarkdown(text(value))
  if (format === 'html') return []
  const data = record(value)
  const rows: Row[] = []
  function addItems(items: unknown, base: number) {
    if (!Array.isArray(items)) return
    items.forEach((raw) => {
      const node = record(raw)
      const level = Math.max(base, Math.min(8, Number(node.level) || base))
      const title =
        text(node.title) || text(node.heading) || text(node.title_zh) || text(node.title_en) || text(raw)
      if (!title) return
      rows.push({ title, level, id: node.id ? String(node.id) : undefined, translations: titles(node) })
      addItems(node.children ?? node.nodes, level + 1)
    })
  }
  if (Array.isArray(data.weeks)) {
    data.weeks.forEach((raw, i) => {
      const week = record(raw)
      const number = String(week.week ?? i + 1)
      const overview = record(week.week_overview)
      const title =
        text(week.title) ||
        text(overview.title_zh) ||
        text(week.title_en) ||
        text(week.title_zh) ||
        text(overview.title_en)
      const prefix = 'Week ' + number + ' · '
      rows.push({
        id: 'week_' + number,
        title: 'Week ' + number + (title ? ' · ' + title : ''),
        level: 1,
        translations: titles(week, prefix) ?? titles(overview, prefix),
      })
      addItems(week.nodes ?? week.knowledge_modules ?? week.key_points, 2)
    })
  } else addItems(data.nodes ?? data.sections ?? data.chapters ?? value, 1)
  return buildTree(rows)
}

export type Progress = Map<string, ReviewNodeProgress>
export function statusUpdate(id: string, status: ReviewStatus, now = Date.now()): ReviewNodeUpdate {
  const interval = { learned: 3, review_due: 1, mastered: 7, not_started: 0 }[status]
  return {
    node_id: id,
    status,
    last_reviewed_at: new Date(now).toISOString(),
    next_review_at: interval ? new Date(now + interval * 86400000).toISOString() : null,
    done: status === 'mastered',
  }
}
export function completion(
  nodes: Node[],
  progress: Progress,
  node: Node,
  done: boolean,
  cascade: boolean,
): ReviewNodeUpdate[] {
  const changed = new Set((cascade ? flattenTree([node]) : [node]).map((row) => row.id))
  let parent = nodes.find((n) => n.id === node.parent_id)
  while (done && parent && parent.children.every((n) => changed.has(n.id) || progress.get(n.id)?.done)) {
    const next = parent.parent_id
    changed.add(parent.id)
    parent = nodes.find((n) => n.id === next)
  }
  return Array.from(changed, (node_id) => ({ node_id, done }))
}
export function applyProgress(courseId: string, current: ReviewNodeProgress[], updates: ReviewNodeUpdate[]) {
  const map: Progress = new Map(current.map((p) => [p.node_id, p]))
  for (const update of updates) {
    const row = map.get(update.node_id) ?? {
      course_id: courseId,
      done: false,
      priority: null,
      estimate_minutes: null,
      status: 'not_started',
      last_reviewed_at: null,
      next_review_at: null,
    }
    map.set(update.node_id, { ...row, ...update })
  }
  return Array.from(map.values())
}
export function scheduleInput(nodes: Node[], progress: Progress) {
  return nodes.map(({ id, title, level }) => {
    const item = progress.get(id)
    return {
      node_id: id,
      title,
      level,
      done: item?.done ?? false,
      priority: item?.priority ?? null,
      estimate_minutes: item?.estimate_minutes ?? null,
      status: item?.status ?? null,
    }
  })
}
