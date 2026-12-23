export interface Placement {
  x: number
  y: number
  w: number
  h: number
}
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high))
export function fit(frame: Placement, width: number, height: number): Placement {
  const w = clamp(frame.w, Math.min(width - 20, 370), width - 20)
  const h = clamp(frame.h, Math.min(height - 20, 390), height - 20)
  const x = clamp(frame.x, 10, width - w - 10)
  const y = clamp(frame.y, 10, height - h - 10)
  return { x, y, w, h }
}
export type WindowKind = 'ask' | 'notes'
const prefix = (kind: WindowKind) => (kind === 'ask' ? 'floating_ask' : 'note_float')
export function stored(kind: WindowKind) {
  const w = kind === 'ask' ? 510 : 570
  const start = fit(
    { x: kind === 'ask' ? innerWidth - w - 26 : 40, y: 82, w, h: Math.min(730, innerHeight - 112) },
    innerWidth,
    innerHeight,
  )
  try {
    const position = JSON.parse(localStorage.getItem(prefix(kind) + '_pos') || 'null')
    const size = JSON.parse(localStorage.getItem(prefix(kind) + '_size') || 'null')
    const frame = {
      x: position?.x ?? start.x,
      y: position?.y ?? start.y,
      w: size?.w ?? start.w,
      h: size?.h ?? start.h,
    }
    if (Object.values(frame).every(Number.isFinite)) return fit(frame, innerWidth, innerHeight)
  } catch {}
  return start
}
export function persist(kind: WindowKind, { x, y, w, h }: Placement) {
  try {
    localStorage.setItem(prefix(kind) + '_pos', JSON.stringify({ x, y }))
    localStorage.setItem(prefix(kind) + '_size', JSON.stringify({ w, h }))
  } catch {}
}
