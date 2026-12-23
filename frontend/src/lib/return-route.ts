import { validWeek } from './studyWeek'
// Only carry navigational state across sign-in. Never carry tokens, receipts or arbitrary URLs.
export function returnRoute(value: string | null) {
  if (
    !value ||
    !/^\/(?:dashboard|home|credits|mistakes|library|files\/[a-zA-Z0-9_-]+\/[1-9][0-9]*|(?:courses|classroom)\/[a-zA-Z0-9_-]+)(?:\?[^#]*)?$/.test(
      value,
    )
  )
    return '/dashboard'
  const url = new URL(value, 'https://example.invalid')
  const query = new URLSearchParams()
  for (const key of ['view', 'mode']) {
    const item = url.searchParams.get(key)
    if (item && /^[a-z_-]{1,40}$/i.test(item)) query.set(key, item)
  }
  if (url.pathname.startsWith('/files/')) {
    const page = url.searchParams.get('page')
    if (page && /^[1-9][0-9]{0,3}$/.test(page)) query.set('page', page)
  }
  if (url.pathname.startsWith('/courses/')) {
    const view = query.get('view')
    const study = view === 'flashcards' || (view === 'quiz' && query.get('mode') === 'practice')
    const from = url.searchParams.get('from')
    if (
      (view === 'resources' || study) &&
      (from === 'library' || from === 'planner' || (study && from === 'resources'))
    )
      query.set('from', from)
    const week = validWeek(url.searchParams.get('week'))
    if (week && (view === 'resources' || query.get('from') === 'resources')) query.set('week', String(week))
  }
  return url.pathname + (query.size ? '?' + query.toString() : '')
}

export function loginRoute() {
  const next = returnRoute(location.pathname + location.search)
  return next === '/dashboard' ? '/login' : '/login?next=' + encodeURIComponent(next)
}
