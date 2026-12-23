import { attachment } from '@/lib/attachments'
import { sourceFile, type QuestionSources, type Selection } from '@/features/sources/selection'
import { signedStorage, type SavedSource } from '@/features/resources/files'
export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  source?: QuestionSources
  sources?: SavedSource[]
  image?: File
  attached?: boolean
  imageUrl?: string | null
  state?: 'typing' | 'stopped' | 'failed'
  error?: string
}

export const keyFor = (user: string, course: string) => 'exam:ask:' + user + ':' + course
export function readThread(key: string): Message[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .filter(
        (row) =>
          row &&
          typeof row.id === 'string' &&
          typeof row.content === 'string' &&
          ['user', 'assistant'].includes(row.role) &&
          row.state !== 'typing',
      )
      .map((row) => {
        const source = row.source
        if (
          !source ||
          (!['revision', 'materials', 'all'].includes(source.selection) &&
            !sourceFile(source.selection) &&
            !(Number.isSafeInteger(source.selection) && source.selection > 0))
        )
          return { ...row, source: undefined }
        return {
          ...row,
          source: {
            selection: source.selection,
            name: typeof source.name === 'string' ? source.name : undefined,
          },
        }
      })
      .slice(-60)
  } catch {
    return []
  }
}
export function withoutDuplicateImage(content: string, imageUrl?: string | null) {
  if (!imageUrl) return content
  const suffix = '\n\n---\n\n![辅助图解](' + imageUrl + ')'
  return content.endsWith(suffix) ? content.slice(0, -suffix.length) : content
}

function storedMessage(message: Message) {
  const item = attachment(message.imageUrl)
  if (item?.kind !== 'diagrams') return message
  return {
    ...message,
    content: withoutDuplicateImage(message.content, message.imageUrl),
    imageUrl: item.stable,
  }
}
function storable(key: string, value: unknown) {
  if (key === 'image') return
  if (key === 'sources' && Array.isArray(value))
    return value.map((s: SavedSource) =>
      signedStorage(s?.storage_url)
        ? { artifact_id: s.artifact_id, file_name: s.file_name, storage_url: '', renew: true }
        : s,
    )
  return value
}

export function saveThread(key: string, thread: Message[]) {
  try {
    if (!thread.length) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(thread.slice(-60).map(storedMessage), storable))
    return true
  } catch {
    return false
  }
}

export function contextFor(thread: Message[], selection: Selection = 'all') {
  const result: { role: string; content: string }[] = []
  for (let i = 1; i < thread.length; i++) {
    const entry = thread[i],
      prior = thread[i - 1]
    if (
      entry.role !== 'assistant' ||
      prior.role !== 'user' ||
      (prior.source?.selection ?? 'all') !== selection ||
      entry.state ||
      !entry.content ||
      !prior.content
    )
      continue
    result.push({ role: 'user', content: prior.content }, { role: 'assistant', content: entry.content })
  }
  return result.slice(-20)
}
