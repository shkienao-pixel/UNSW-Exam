'use strict'
const screens = window.examScreens
const get = (id) => document.getElementById(id)
const modes = Array.from(document.querySelectorAll('[data-mode]'))
const detail = get('detail')
const sidebar = get('gallery')
const jump = get('jump')
const catalog = get('catalog')
const layout = sidebar.parentNode
const search = get('search')
const groupTitles = new Map()
const preview = document.querySelector('.live')
const previewRoot = preview.href
const modules = {
  login: 'login',
  register: 'register',
  guest: 'guest',
  dashboard: 'dashboard',
  resume: 'dashboard',
  switch: 'flashcards',
  library: 'library',
  resources: 'resources',
  groups: 'resources',
  flashcards: 'flashcards',
  history: 'flashcards',
  recall: 'flashcards',
  bilingual: 'flashcards',
  review: 'flashcards',
  spend: 'flashcards',
  papers: 'quiz',
  exam: 'quiz',
  practice: 'practice',
  support: 'practice',
  graded: 'quiz',
  mistakes: 'mistakes',
  planner: 'planner',
  summary: 'course-summary',
  outline: 'outline',
  classroom: 'classroom',
  lesson: 'lesson',
  ask: 'flashcards',
  notes: 'course-summary',
  credits: 'credits',
}
let index = 0
let device = matchMedia('(max-width:750px)').matches ? 'phone' : 'desktop'

const links = []
for (const group of new Set(screens.map((screen) => screen.group))) {
  const label = document.createElement('h2')
  label.textContent = group
  sidebar.append(label)
  groupTitles.set(group, label)
  for (const [i, item] of screens.entries()) {
    if (item.group !== group) continue
    const link = document.createElement('button')
    link.type = 'button'
    const order = document.createElement('span')
    order.textContent = String(i + 1).padStart(2, '0')
    link.append(order, item.title)
    link.dataset.screen = item.id
    link.onclick = () => {
      view(i, device)
      if (catalog.open) catalog.close()
    }
    sidebar.append(link)
    links.push(link)
  }
}
function view(next, mode) {
  index = (next + screens.length) % screens.length
  device = mode
  const item = screens[index]
  const mobile = mode === 'phone'
  const [width, height] = mobile ? [390, 844] : [1440, 960]
  document.body.classList.toggle('phone', mobile)
  get('title').textContent = item.title
  get('description').textContent = item.note
  get('position').value = String(index + 1).padStart(2, '0') + ' / ' + screens.length
  get('spec').textContent = width + ' × ' + height
  get('jump-label').textContent = item.title
  const page = item.id.startsWith('admin-') ? 'admin' : modules[item.id]
  preview.href = previewRoot + (page ? '?page=' + page : '')
  document.title = item.title + ' · Exam Master 图册'
  for (const button of modes) button.setAttribute('aria-pressed', String(button.dataset.mode === device))
  for (const [i, link] of links.entries()) {
    if (i === index) {
      link.setAttribute('aria-current', 'page')
      link.scrollIntoView({ block: 'nearest' })
    } else link.removeAttribute('aria-current')
  }
  const img = get('screen')
  img.width = width
  img.height = height
  img.alt = item.title + ' · ' + (mobile ? '手机深色界面' : '桌面浅色界面')
  const filename = item.id + '-' + device + '.webp'
  img.src = window.examAssets?.[filename] ?? 'screens/' + filename
  if (detail.open) updateLarge()
  const hash = '#' + mode + '/' + item.id
  if (location.hash !== hash) history.replaceState(null, '', hash)
}
function restore() {
  const [mode, id] = location.hash.slice(1).split('/')
  const target = screens.findIndex((item) => item.id === id)
  view(target < 0 ? 0 : target, ['desktop', 'phone'].includes(mode) ? mode : device)
}
function updateLarge() {
  get('large').src = get('screen').src
  get('large').alt = get('screen').alt
  detail.querySelector('.viewer').scrollTo(0, 0)
}
modes.forEach((btn) => {
  btn.onclick = () => view(index, btn.dataset.mode)
})
get('next').onclick = () => view(index + 1, device)
get('previous').onclick = () => view(index - 1, device)
function filterCatalog() {
  const q = search.value.trim().toLowerCase()
  const found = new Set()
  for (const [i, screen] of screens.entries()) {
    const match = [screen.title, screen.id, screen.group, screen.note].join(' ').toLowerCase().includes(q)
    links[i].hidden = !match
    if (match) found.add(screen.group)
  }
  for (const [group, heading] of groupTitles) heading.hidden = !found.has(group)
  get('empty').hidden = !!found.size
}
search.oninput = filterCatalog
search.onkeydown = (e) => {
  if (e.isComposing) return
  const first = links.find((link) => !link.hidden)
  if (e.key === 'Enter') first?.click()
  if (e.key === 'ArrowDown') first?.focus()
}
jump.onclick = () => {
  catalog.append(sidebar)
  catalog.showModal()
  jump.setAttribute('aria-expanded', 'true')
  links[index].focus()
  links[index].scrollIntoView({ block: 'center' })
}
get('close-catalog').onclick = () => catalog.close()
catalog.onclose = () => {
  search.value = ''
  filterCatalog()
  layout.prepend(sidebar)
  jump.setAttribute('aria-expanded', 'false')
  const target = jump.getClientRects().length ? jump : links[index]
  target.focus({ preventScroll: true })
  links[index].scrollIntoView({ block: 'nearest' })
}
catalog.onclick = (e) => {
  const rect = catalog.getBoundingClientRect()
  if (e.target === catalog && (e.clientY < rect.top || e.clientX < rect.left || e.clientX > rect.right))
    catalog.close()
}
matchMedia('(max-width:820px)').addEventListener('change', (e) => {
  if (!e.matches && catalog.open) catalog.close()
})
get('enlarge').onclick = () => {
  updateLarge()
  detail.showModal()
}
get('close').onclick = () => detail.close()
detail.onclose = () => get('enlarge').focus({ preventScroll: true })
detail.addEventListener('click', (e) => {
  if (e.target === detail || e.target === get('large')) detail.close()
})
document.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || catalog.open || event.defaultPrevented) return
  const dir = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (!dir) return
  event.preventDefault()
  view(index + dir, device)
  if (sidebar.contains(document.activeElement)) links[index].focus({ preventScroll: true })
})
window.addEventListener('hashchange', restore)
restore()
