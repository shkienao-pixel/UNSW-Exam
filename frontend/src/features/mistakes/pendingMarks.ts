// Store intent, never a prompt, explanation, signed link or draft. Reopening the set
// offers an explicit retry. A late acknowledgement cannot clear a newer decision.
export type Mark = { index: number; passed: boolean; revision: string }
export function pendingMarks(key: string | null, size: number): Mark[] {
  if (!key) return []
  try {
    const values: unknown = JSON.parse(sessionStorage.getItem(key) || '[]')
    if (!Array.isArray(values)) return []
    return values.filter(
      (m) =>
        m &&
        Number.isInteger(m.index) &&
        m.index >= 0 &&
        m.index < size &&
        typeof m.passed === 'boolean' &&
        typeof m.revision === 'string',
    )
  } catch {
    return []
  }
}
export function saveIntent(key: string | null, size: number, mark: Mark, acknowledged = false) {
  if (!key) return
  try {
    const entries = pendingMarks(key, size).filter(
      (m) => m.index !== mark.index || (acknowledged && m.revision !== mark.revision),
    )
    if (!acknowledged) entries.push(mark)
    if (entries.length) sessionStorage.setItem(key, JSON.stringify(entries))
    else sessionStorage.removeItem(key)
  } catch {
    /* In-memory error and retry remain available in private browsing. */
  }
}
