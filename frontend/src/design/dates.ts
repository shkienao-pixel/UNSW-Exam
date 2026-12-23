export const campusZone = 'Australia/Sydney'
export const systemZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(zone: string) {
  let f = formatters.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    formatters.set(zone, f)
  }
  return f
}
export function fields(date: Date, zone: string) {
  const parts = Object.fromEntries(
    formatter(zone)
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  )
  return { day: parts.year + '-' + parts.month + '-' + parts.day, clock: parts.hour + ':' + parts.minute }
}
export function validDay(day: string) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(day)) return false
  const d = new Date(day + 'T00:00:00Z')
  return Number.isFinite(d.getTime()) && d.toISOString().startsWith(day)
}
const minute = 60_000
function offsetAt(time: number, zone: string) {
  const { day, clock } = fields(new Date(time), zone)
  return (Date.parse(day + 'T' + clock + ':00Z') - time) / minute
}
// A wall-clock time may have zero, one, or two UTC instants at a DST transition.
// Only return candidates that round-trip to exactly the day and minute the student chose.
export function moments(day: string, clock: string, zone: string) {
  if (!validDay(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) return []
  const wall = Date.parse(day + 'T' + clock + ':00Z')
  const offsets = new Set([-36, 0, 36].map((hours) => offsetAt(wall + hours * 60 * minute, zone)))
  return Array.from(offsets)
    .flatMap((offset) => {
      const instant = new Date(wall - offset * minute)
      const value = fields(instant, zone)
      if (value.day !== day || value.clock !== clock) return []
      const hours = Math.floor(Math.abs(offset) / 60),
        minutes = Math.abs(offset) % 60
      return [
        {
          iso: instant.toISOString(),
          label:
            'UTC' +
            (offset < 0 ? '−' : '+') +
            String(hours).padStart(2, '0') +
            ':' +
            String(minutes).padStart(2, '0'),
        },
      ]
    })
    .sort((a, b) => a.iso.localeCompare(b.iso))
}
export function calendarDays(month: string) {
  const start = new Date(month + '-01T00:00:00Z')
  const first = (start.getUTCDay() + 6) % 7
  const days = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate()
  return Array.from({ length: Math.ceil((first + days) / 7) * 7 }, (_, n) =>
    n >= first && n < first + days ? month + '-' + String(n - first + 1).padStart(2, '0') : '',
  )
}
export function shiftDay(day: string, days: number, months = 0) {
  const date = new Date(day + 'T00:00:00Z')
  if (months) {
    const original = date.getUTCDate()
    date.setUTCDate(1)
    date.setUTCMonth(date.getUTCMonth() + months)
    const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0))
    date.setUTCDate(Math.min(original, end.getUTCDate()))
  }
  date.setUTCDate(date.getUTCDate() + days)
  return date.getUTCFullYear() < 1000 || date.getUTCFullYear() > 9999 ? day : date.toISOString().slice(0, 10)
}
