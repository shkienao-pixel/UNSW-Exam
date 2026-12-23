// Small, self-contained reading samples. Escape filenames and content including any
// locally edited metadata. Uploaded documents are never rendered or sent anywhere.
import { answer, translated } from './bilingual.mjs'

export function sampleCards(course, file) {
  if (file?.doc_type === 'tutorial') return course.cards.slice(2)
  if (file?.doc_type === 'lecture') return course.cards.slice(0, 2)
  if (file?.doc_type === 'past_exam')
    return course.cards.filter((c) => c.type === 'mcq' || c === course.cards[0])
  return course.cards
}

const escape = (value) =>
  String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const parts = (value) => value.replace('【English】\n', '').split('\n\n【中文】\n')
export function materialPage(course, file) {
  const paper = file.doc_type === 'past_exam'
  const lessons = sampleCards(course, file)
    .map((item, i) => {
      const prompt = item.question ?? item.front
      const [en, zh] = parts(item.explanation ?? item.back)
      const options = item.options?.map((text, j) => '<li>' + escape(text) + '</li>').join('')
      return (
        '<article><h2>' +
        (i + 1) +
        '. ' +
        escape(prompt) +
        '</h2>' +
        (options ? '<ol type="A">' + options + '</ol>' : '') +
        (paper ? '' : '<p>' + escape(en) + '</p><p lang="zh-CN">' + escape(zh) + '</p>') +
        '</article>'
      )
    })
    .join('')
  const name = escape(file.file_name.replace(/\.pdf$/i, ''))
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
    name +
    '</title><style>' +
    'html{color-scheme:light dark;font:16px/1.55 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;background:light-dark(#f6f7fb,#15171c);color:light-dark(#1c1c20,#f4f5f9)}body{max-width:68ch;margin:auto;padding:clamp(14px,4vw,48px);overflow-wrap:anywhere}header{font-weight:600;color:light-dark(#065fc4,#75baff);font-size:.82rem}h1{font-size:clamp(1.45rem,4vw,2.1rem);line-height:1.15;letter-spacing:-.035em;margin:.5em 0 .9em}article{padding:18px 0 10px;border-top:1px solid light-dark(#d6d9e1,#343841)}h2{font-size:1.12rem;margin:0 0 10px;line-height:1.38}p,ol{margin:6px 0 12px}p[lang],small{color:light-dark(#525865,#b8bfcd)}ol{padding-inline-start:1.7em}li{padding:3px 0}</style></head><body>' +
    '<header>' +
    escape(course.info.code) +
    (file.week ? ' · Week ' + escape(file.week) : '') +
    ' · Sample / 本机样例</header><h1>' +
    name +
    '</h1>' +
    (file.status === 'approved' ? lessons : '<p>Preview placeholder · 仅显示样例文件名</p>') +
    '</body></html>'
  )
}

export function sampleReply(course, file, question) {
  const cards = sampleCards(course, file)
  const example = (en, zh) => answer(en + '\n\n*Local sample.*', zh + '\n\n*本机样例回答。*')
  if (/Ask one question|用英文问我一道题/i.test(question)) {
    const q = cards[0].front ?? cards[0].question
    return example(q, translated(q, 'zh') || q)
  }
  if (course.info.id === 'vision' && file.doc_type === 'tutorial') {
    if (/术语|Key terms/i.test(question))
      return example(
        '**Gradient** is the direction of steepest increase in intensity. **Edge tangent** is the direction along the edge. The gradient is perpendicular to the edge tangent.',
        '**Gradient（梯度）** 指向灰度上升最快的方向。**Edge tangent（边缘切线）** 沿着边缘。两者互相垂直。',
      )
    if (/垂直|perpendicular|why/i.test(question))
      return example(
        'Intensity changes most across an edge and very little along it. The gradient points in the direction of steepest increase, so it is perpendicular to the edge tangent.',
        '沿着边缘走，灰度几乎不变。横穿边缘，灰度变化最大。梯度指向增大最快的方向，所以它垂直于边缘的切线。',
      )
  }
  const sections = cards.map((c) => parts(c.back ?? c.explanation)).slice(0, 3)
  return example(...[0, 1].map((n) => sections.map((row) => row[n]).join('\n\n')))
}
