import type { StreamEvent } from './generation'

function parseLine(line: string): StreamEvent | undefined {
  if (!line.startsWith('data:')) return
  try {
    const event = JSON.parse(line.slice(5).trim())
    if (event && ['status', 'token', 'done', 'error'].includes(event.type)) return event
  } catch {
    // Some providers interleave non-JSON keepalive frames.
  }
}

/** The FastAPI stream sends one JSON object per data line, split at arbitrary UTF-8 boundaries. */
export async function* readEvents(response: Response): AsyncGenerator<StreamEvent> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('未收到回答，请重试。')
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const lines = buffer.split(/\r?\n/)
      buffer = done ? '' : (lines.pop() ?? '')
      for (const line of lines) {
        const event = parseLine(line)
        if (event) {
          yield event
          if (event.type === 'done' || event.type === 'error') return
        }
      }
      if (done) throw new Error('回答中断，请重试。')
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
