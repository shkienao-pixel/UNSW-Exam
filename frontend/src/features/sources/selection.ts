import type { Artifact, ScopeSet } from '@/lib/types'

export type Selection = 'all' | 'materials' | 'revision' | number | `file:${number}`

export function sourceFile(value: unknown) {
  if (typeof value !== 'string' || !/^file:[1-9]\d*$/.test(value)) return
  const id = Number(value.slice(5))
  return Number.isSafeInteger(id) ? id : undefined
}
export interface QuestionSources {
  selection: Selection
  name?: string
}

export function availableFiles(files: Artifact[]) {
  return files.filter((f) => f.status === 'approved' && !f.is_locked)
}
export function selectedFiles(ids: number[], files: Artifact[]) {
  const set = new Set(ids)
  return availableFiles(files)
    .filter((file) => set.has(file.id))
    .map((file) => file.id)
}
export function customGroups(rows: ScopeSet[]) {
  return rows.filter((g) => !g.is_default)
}
export function sourceName({ selection, name }: QuestionSources, zh: boolean) {
  if (sourceFile(selection)) return name || (zh ? '指定资料' : 'Selected file')
  if (typeof selection === 'number') return name ?? (zh ? '我的分组' : 'My group')
  if (selection === 'materials') return zh ? '课程资料' : 'Course files'
  if (selection === 'revision') return zh ? '复习总结' : 'Revision notes'
  return zh ? '直接问答' : 'Direct answer'
}
export function sourceParams(selection: Selection): {
  scope?: number
  artifact?: number
  mode: 'all' | 'materials' | 'revision'
} {
  if (typeof selection === 'number') return { scope: selection, mode: 'materials' }
  if (selection === 'all' || selection === 'revision' || selection === 'materials')
    return { scope: undefined, mode: selection }
  const artifact = sourceFile(selection)
  if (!artifact) throw new Error('Invalid material')
  return { mode: 'materials', artifact }
}
