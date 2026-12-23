import { NextResponse } from 'next/server'

const PRIVATE = { 'Cache-Control': 'private, no-store' }

export function apiError(message: string, status: number, more: Record<string, unknown> = {}) {
  return NextResponse.json({ ...more, error: message }, { status, headers: PRIVATE })
}

export function backend(path: string) {
  const publicUrl = process.env.NEXT_PUBLIC_API_URL
  const base =
    process.env.BACKEND_URL ||
    (publicUrl && /^https?:\/\//i.test(publicUrl) ? publicUrl : 'http://localhost:8005')
  return new URL(base.replace(/\/+$/, '') + '/' + path.replace(/^\/+/, ''))
}

export class BadRequest extends Error {
  constructor(
    message = 'Invalid request',
    readonly status = 400,
  ) {
    super(message)
  }
}

/** Limit both declared and chunked request bodies before JSON or multipart parsing. */
export async function bounded(request: Request, limit = 1024 * 1024) {
  const length = Number(request.headers.get('content-length') ?? 0)
  if (length > limit) throw new BadRequest('Request too large', 413)
  const reader = request.body?.getReader()
  if (!reader) throw new BadRequest()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > limit) {
        void reader.cancel().catch(() => {})
        throw new BadRequest('Request too large', 413)
      }
      chunks.push(new Uint8Array(part.value))
    }
  } finally {
    reader.releaseLock()
  }
  const type = request.headers.get('content-type') || 'application/json'
  return new Response(new Blob(chunks), { headers: { 'Content-Type': type } })
}

export async function readObject(request: Request, limit?: number): Promise<Record<string, unknown>> {
  const body = await bounded(request, limit)
  const value = await body.json().catch(() => null)
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequest()
  return value
}

export function authenticated(handler: (request: Request, bearer: string) => Promise<Response>) {
  return async (request: Request) => {
    const token = request.headers.get('authorization')
    if (!token || !/^Bearer \S+$/i.test(token)) return apiError('Unauthorized', 401)
    try {
      return await handler(request, token)
    } catch (error) {
      if (error instanceof BadRequest) return apiError(error.message, error.status)
      return apiError('Study service unavailable', 502)
    }
  }
}

/** Never forward browser cookies or follow redirects with a student token. */
export async function forward(url: URL, request: Request, bearer: string, body?: unknown) {
  const headers = new Headers({ Authorization: bearer })
  const form = body instanceof FormData
  if (!form && body !== undefined) headers.set('Content-Type', 'application/json')
  const res = await fetch(url, {
    method: request.method,
    headers,
    cache: 'no-store',
    redirect: 'error',
    signal: request.signal,
    body: form ? body : JSON.stringify(body),
  })
  if (res.status === 204) return new NextResponse(null, { status: 204, headers: PRIVATE })
  if (res.status >= 500) return apiError('Study service unavailable', res.status)
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    const detail = typeof data?.detail === 'string' ? data.detail : 'Request failed'
    const extra = res.status === 402 ? { balance: data?.balance, required: data?.required } : {}
    return apiError(detail, res.status, extra)
  }
  if (!res.headers.get('content-type')?.includes('application/json'))
    return apiError('Invalid service response', 502)
  return new NextResponse(res.body, {
    status: res.status,
    headers: { ...PRIVATE, 'Content-Type': 'application/json' },
  })
}
