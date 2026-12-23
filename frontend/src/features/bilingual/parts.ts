import type { Lang } from '@/lib/i18n'

export type Parts = { en?: string; zh?: string; shared?: string }
export function pairText(en: string, zh: string) {
  return '【English】\n' + en.trim() + '\n\n【中文】\n' + zh.trim()
}
export function readableText(parts: Parts) {
  if (parts.shared) return parts.shared
  return parts.en && parts.zh ? pairText(parts.en, parts.zh) : (parts.en ?? parts.zh ?? '')
}

// Recognise only actual language headings. A sentence containing an English technical term
// is still a single Chinese answer. Never parse data or markers inside a fenced code block.
const marker =
  /(?:【|\[)(English(?:\s+(?:answer|analysis|explanation))?|中文(?:答案|解析|解释|解答)?)(?:】|\])|^(?:#{1,4}\s*|\*{2})?(English(?:\s+(?:answer|analysis|explanation))?|中文(?:答案|解析|解释|解答)?)(?:\*{2})?(?:\s*[:：](?:\*{2})?|[ \t]*$)/gim
const han = /[\p{Script=Han}]/u
const latin = /[a-z]/i
function prose(text: string) {
  return text
    .replace(
      /```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|https?:\/\/\S+/g,
      ' ',
    )
    .trim()
}
export function sourceLanguage(text: string): Lang {
  return han.test(prose(text)) ? 'zh' : 'en'
}
export function otherLanguage(text: string): Lang {
  return sourceLanguage(text) === 'en' ? 'zh' : 'en'
}

function symbolicExpression(text: string) {
  // A formula has one rendering in both languages. Keep any accompanying prose translatable.
  if (!/[=÷×<≥≤≈^+*/−]|[0-9]\s*-\s*[0-9]/.test(text)) return false
  const math = text.replace(
    /\b(?:sin|cos|tan|log|ln|exp|sqrt|min|max|abs|lim|det|sum|argmax|argmin)\b(?=\s*[(\d_])/gi,
    '',
  )
  return !/[a-z]{2}/i.test(math) && !/https?:|@|[<>][a-z]/i.test(math)
}

export function splitAnswer(text: string): Parts {
  const source = text.trim()
  if (!source) return {}
  const masked = source.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`/g, (s) => ' '.repeat(s.length))
  const headings = [...masked.matchAll(marker)]
  if (headings.length && !source.slice(0, headings[0].index).trim()) {
    const parts: Parts = {}
    for (const [index, entry] of headings.entries()) {
      const lang = han.test(entry[1] ?? entry[2]) ? 'zh' : 'en'
      const value = source.slice((entry.index ?? 0) + entry[0].length, headings[index + 1]?.index).trim()
      if (value) parts[lang] = [parts[lang], value].filter(Boolean).join('\n\n')
    }
    if (parts.en || parts.zh) return parts
  }
  // Legacy decks occasionally store a pair of separate, unlabelled paragraphs.
  const paragraphs = source.split(/\n\s*\n/).map((s) => s.trim())
  if (paragraphs.length === 2 && !source.includes('```')) {
    const en = paragraphs.find((s) => !han.test(s) && /[a-z]{2,}\s+[a-z]+/i.test(s))
    const zh = paragraphs.find((s) => han.test(s) && /[。！？]/.test(s))
    if (en && zh) return { en, zh }
  }
  const visible = prose(source)
  if (
    !han.test(visible) &&
    (!latin.test(visible) ||
      symbolicExpression(visible) ||
      /^(?:O|Θ|Ω|o|ω)\s*\([A-Za-z0-9\s^/*+\-·|(),.√²³≤≥]+\)\.?$/.test(visible) ||
      /^(?:[A-Z](?:[,、/ ]+[A-Z])*|[A-Z]{2,6}\d*|(?:\d+\.?\d*\s*)?(?:ms|km|cm|mm|kg|kHz|MHz|GHz|KB|MB|GB|m\/s))\.?$/.test(
        visible,
      ))
  )
    return { shared: source }
  const grade = source.match(/^正确答案是\s*([A-Z])[。.!！]?$/)
  if (grade) return { en: 'The correct answer is ' + grade[1] + '.', zh: source }
  if (/^(?:correct|回答正确)[。.!！]?$/i.test(source))
    return { en: latin.test(source) ? source : 'Correct.', zh: han.test(source) ? source : '回答正确！' }
  return { [sourceLanguage(source)]: source }
}

export function missingPart(parts: Parts): { target: Lang; text: string } | undefined {
  if (parts.shared || (parts.en && parts.zh)) return
  if (parts.en) return { target: 'zh', text: parts.en }
  if (parts.zh) return { target: 'en', text: parts.zh }
}

// Wrong-language echoes are failures, not a second answer. Symbols and names are shared.
export function validTranslation(value: string, target: Lang) {
  const s = prose(value)
  return (
    !!value.trim() && ((!han.test(s) && !latin.test(s)) || (target === 'zh' ? han.test(s) : latin.test(s)))
  )
}
