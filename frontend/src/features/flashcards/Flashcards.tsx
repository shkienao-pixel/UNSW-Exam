'use client'

import { useState } from 'react'
import type { Output } from '@/lib/types'
import { useLang } from '@/lib/i18n'
import { useRecordMistakes } from '@/features/mistakes/useRecordMistakes'
import { Generated } from '@/features/outputs/Generated'
import { Blank, Notice } from '@/design/ui'
import { parseDeck } from './deck'
import { Player } from './Player'
import { sampleDeck } from './sample'
import './flashcards.css'

function Deck({ courseId, output }: { courseId: string; output: Output }) {
  const zh = useLang().lang === 'zh'
  const [cards] = useState(() => parseDeck(output.content))
  const { error, mark, message, clearMessage } = useRecordMistakes(courseId, output, 'flashcards', cards)
  if (!cards.length)
    return (
      <Blank
        title={zh ? '这组卡片无法读取' : 'Cannot read this deck'}
        detail={zh ? '请从历史记录中选择其他卡组。' : 'Choose another set from history.'}
      />
    )
  return (
    <>
      <Notice>
        {error && (
          <>
            <span>{error.message}</span>{' '}
            <button type="button" className="action-link" onClick={error.retry}>
              {zh ? '重试保存' : 'Retry save'}
            </button>
          </>
        )}
      </Notice>
      <Player courseId={courseId} output={output.id} cards={cards} onMark={mark} onReset={clearMessage} />
      <p role="status" className="text-center mt-4 fine">
        {message}
      </p>
    </>
  )
}

export default function Flashcards({ courseId }: { courseId: string }) {
  const { lang } = useLang()
  return (
    <Generated
      courseId={courseId}
      kind="flashcards"
      sample={
        <>
          <p className="deck-sample">
            {lang === 'zh'
              ? '访客示例 · 仅在本页练习，不保存记录'
              : 'Guest preview · Results stay on this page'}
          </p>
          <Player courseId={courseId} sample cards={sampleDeck()} />
        </>
      }
    >
      {(output) => <Deck courseId={courseId} output={output} />}
    </Generated>
  )
}
