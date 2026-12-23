import { humanizeError } from './messages'

interface ErrorBody {
  detail?: unknown
  error?: string
  message?: string
  balance?: number
  required?: number
}

export class ApiError extends Error {
  readonly code: string
  readonly balance?: number
  readonly required?: number

  constructor(
    readonly status: number,
    body: ErrorBody,
  ) {
    super(humanizeError(body.detail || body.error || body.message, status))
    this.name = 'ApiError'
    this.code =
      status === 402
        ? 'INSUFFICIENT_CREDITS'
        : body.detail === 'INVITE_REQUIRED' ||
            body.detail === 'ACTIVATION_UNAVAILABLE' ||
            body.detail === 'REGISTRATION_PENDING'
          ? body.detail
          : 'HTTP_' + status
    this.balance = body.balance
    this.required = body.required
  }
}

export function errorMessage(error: unknown, fallback = '操作未完成，请重试。') {
  return error instanceof Error && error.message ? error.message : fallback
}

export async function responseError(response: Response) {
  const body: ErrorBody | null = await response.json().catch(() => null)
  return new ApiError(response.status, body || { detail: response.statusText })
}

export async function fetchResponse(url: string, init: RequestInit) {
  try {
    return await fetch(url, init)
  } catch (error) {
    if (init.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error
    throw new ApiError(0, { detail: 'Network disconnected' })
  }
}
