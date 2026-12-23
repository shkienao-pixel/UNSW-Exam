/** A document identifies an object. Only the UI needs its temporary download token. */
export function attachment(value: unknown) {
  if (typeof value !== 'string' || !value.includes('/object/sign/exam-study-images/')) return
  try {
    const url = new URL(value)
    if (!['https:', 'http:'].includes(url.protocol)) return
    const match = url.pathname.match(
      /\/storage\/v1\/object\/sign\/exam-study-images\/(answers|questions|diagrams|notes)\/([a-zA-Z0-9_-]+)\/([0-9a-f]{32}\.(?:jpg|png|gif|webp))$/,
    )
    if (!match) return
    const [, kind, scope, file] = match
    return {
      kind,
      path: kind + '/' + scope + '/' + file,
      stable: url.origin + url.pathname,
      temporary: !!url.search,
    }
  } catch {
    return
  }
}

export function durableAnswer(value: string) {
  return value.replace(/^\[IMG:(https?:\/\/[^\]]+)\]/, (tag, url: string) => {
    const media = attachment(url)
    return media?.kind === 'answers' ? '[IMG:' + media.stable + ']' : tag
  })
}

export function durableNoteField(key: string, value: unknown) {
  if (key !== 'url') return value
  const item = attachment(value)
  return item?.kind === 'notes' ? item.stable : value
}
