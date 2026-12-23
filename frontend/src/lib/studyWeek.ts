// Week 1 should not match Week 10, or the "1" in COMP9517.
const weekPattern =
  /(?:^|(?<=[^a-z]))(?:week|wk|w)[\s._-]*0*(\d{1,2})(?!\d)|第\s*0*(\d{1,2})\s*[周週]|第\s*([一二三四五六七八九十]{1,3})\s*[周週]/gi
function readChinese(text: string) {
  const digits = '一二三四五六七八九'
  if (/^[一二三四五六七八九]$/.test(text)) return digits.indexOf(text) + 1
  const parts = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(text)
  return parts
    ? (parts[1] ? digits.indexOf(parts[1]) + 1 : 1) * 10 + (parts[2] ? digits.indexOf(parts[2]) + 1 : 0)
    : 0
}

export function teachingWeek(input: string) {
  const weeks = new Set<number>()
  const query = input
    .normalize('NFKC')
    .replace(weekPattern, (token: string, en: string, zh: string, numerals: string) => {
      const value = numerals ? readChinese(numerals) : Number(en ?? zh)
      if (!value) return token
      weeks.add(value)
      return ' '
    })
  return { query, weeks, week: weeks.size === 1 ? [...weeks][0] : 0 }
}

export function validWeek(input: string | null) {
  return input && /^[1-9]\d?$/.test(input) ? Number(input) : 0
}
