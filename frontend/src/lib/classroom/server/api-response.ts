import { NextResponse } from 'next/server'
const headers = { 'Cache-Control': 'private, no-store' }

export function apiError(code: string, status: number, error: string) {
  return NextResponse.json({ success: false, errorCode: code, error }, { status, headers })
}
export function apiSuccess<T extends Record<string, unknown>>(value: T, status = 200) {
  return NextResponse.json({ success: true, ...value }, { status, headers })
}
