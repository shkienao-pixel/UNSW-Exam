import { useLang } from '@/lib/i18n'

// A writing aid for English short answers. Never pass the draft to the translation service.
export function EnglishCount({ text }: { text: string }) {
  const zh = useLang().lang === 'zh'
  const count = text.match(/[a-z]+(?:[’'-][a-z]+)*/gi)?.length ?? 0
  if (!count) return null
  return (
    <span className="fine">{zh ? '英文 ' + count + ' 词' : count + (count === 1 ? ' word' : ' words')}</span>
  )
}
