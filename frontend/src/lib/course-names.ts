// Original catalog values remain searchable. Reference titles and links in docs/课程名称.md.
export const handbook: Record<string, readonly [string, string]> = {
  COMP9517: ['Computer Vision', '计算机视觉'],
  COMP9417: ['Machine Learning', '机器学习'],
  COMP9414: ['Artificial Intelligence', '人工智能'],
  COMP9321: ['Data Services Engineering', '数据服务工程'],
  COMP9024: ['Data Structures and Algorithms', '数据结构与算法'],
  COMP9021: ['Principles of Programming', '编程原理'],
  COMP1521: ['Computer Systems Fundamentals', '计算机系统基础'],
  ACCT5996: ['Management Accounting and Business Analysis', '管理会计与商业分析'],
  MATH1151: ['Mathematics for Actuarial Studies and Finance 1A', '精算与金融数学 1A'],
  GSOE9820: ['Engineering Project Management', '工程项目管理'],
  TABL5543: ['Business and Company Law', '商业与公司法'],
  TABL5551: ['Taxation Law', '税法'],
  COMP9311: ['Database Systems', '数据库系统'],
}

type Identity = { code: string; name: string }

export function courseNames({ code, name }: Identity) {
  const id = code.replace(/[^a-z0-9]/gi, '').toUpperCase()
  const raw = name.trim()
  const parts = raw.split(/\s+(?:\||·|—)\s+|\s*\/\s*(?=[\u3400-\u9fff])/u)
  const isZh = (s: string) => /[\u3400-\u9fff]/.test(s)
  const standard = Object.hasOwn(handbook, id) ? handbook[id] : undefined
  // A pair maintained explicitly in the course catalog takes precedence.
  if (parts.length === 2 && parts.every(Boolean) && isZh(parts[0]) !== isZh(parts[1])) {
    return isZh(parts[0]) ? { en: parts[1], zh: parts[0] } : { en: parts[0], zh: parts[1] }
  }
  if (standard) return { en: standard[0], zh: standard[1] }
  return isZh(raw) ? { zh: raw, en: '' } : { en: raw, zh: '' }
}

export function courseTitle(course: Identity) {
  const { en, zh } = courseNames(course)
  return [en, zh].filter(Boolean).join(' · ')
}
export function courseMatches(course: Identity, query: string) {
  const fold = (s: string) =>
    s
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '')
  const data = fold([course.code, course.name, courseTitle(course)].join(' '))
  if (!query.trim()) return true
  if (!fold(query)) return false
  return query
    .trim()
    .split(/\s+/u)
    .every((word) => data.includes(fold(word)))
}

export function courseOption(course: Identity & { id: string }) {
  const { en, zh } = courseNames(course)
  return {
    value: course.id,
    label: course.code,
    detail: [en, zh].filter(Boolean).join(' · '),
    keywords: course.name,
  }
}

export function courseLabel(course: Identity) {
  return course.code + ' · ' + courseTitle(course)
}
