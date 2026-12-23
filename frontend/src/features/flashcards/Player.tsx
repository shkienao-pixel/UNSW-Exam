'use client'

import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, CircleCheck, RotateCcw, RotateCw, X } from 'lucide-react'
import Link from 'next/link'
import { courseUrl } from '@/lib/navigation'
import { Button, Notice, Tool } from '@/design/ui'
import { keepDeck, lastDeck } from '@/features/workspace/recent'
import { useAuth } from '@/lib/auth-context'
import { useLang } from '@/lib/i18n'
import { AnswerPair, ChoiceAnswer } from '@/features/bilingual/AnswerPair'
import { TranslatablePanel } from '@/features/exams/Translation'
import { TermCard, StudyText } from './TermCard'
import { start, studyReducer, totals, type Card } from './deck'

export function Player({
  courseId,
  sample = false,
  output,
  cards,
  onMark,
  onReset,
}: {
  courseId: string
  sample?: boolean
  output?: number
  cards: Card[]
  onReset?: () => void
  onMark?: (index: number, passed: boolean) => void
}) {
  const { user, role } = useAuth()
  const owner = role !== 'guest' && !sample && output ? user?.id : undefined
  const [resume] = useState(() => {
    const saved = owner && lastDeck(owner, courseId)
    return saved && saved.output === output && saved.total === cards.length ? saved : null
  })
  const [subset, scope] = useState<number[] | undefined>(resume?.subset)
  const positions = subset ?? cards.map((_, i) => i)
  const [{ index, flipped, chosen, marks }, dispatch] = useReducer(studyReducer, {
    ...start,
    index: resume?.index ?? 0,
    marks: resume?.marks ?? {},
  })
  const originalIndex = positions[index]
  const count = positions.length
  const pending = positions.filter((_, i) => marks[i] !== true)
  const skipped = positions.filter((_, i) => marks[i] === undefined).length
  useEffect(() => {
    if (!owner || !output) return
    // A completed round with weak spots should resume on the first pending card.
    const total = cards.length
    if (index >= count) {
      const weak = (subset ?? Array.from({ length: total }, (_, i) => i)).filter((_, i) => marks[i] !== true)
      keepDeck(
        owner,
        courseId,
        weak.length ? { output, index: 0, total, subset: weak } : { output, index: total, total },
      )
    } else keepDeck(owner, courseId, { output, index, total, subset, marks })
  }, [owner, courseId, output, index, cards.length, marks, count, subset])
  const { lang } = useLang()
  const zh = lang === 'zh'
  const card = cards[originalIndex]
  const deck = useRef<HTMLDivElement>(null)
  const previousIndex = useRef(index)
  useLayoutEffect(() => {
    const changed = previousIndex.current !== index
    previousIndex.current = index
    const root = deck.current
    const scroller = root?.closest('#study-main')
    if (!root || !scroller) return
    const bounds = scroller.getBoundingClientRect()
    const top = bounds.top + 14
    const start = root.getBoundingClientRect().top
    if (changed) {
      if (start < top) scroller.scrollBy({ top: start - top })
      return
    }
    if (!chosen && !flipped) return
    const feedback = root.querySelector(chosen ? '.deck-mcq .notice' : '.deck-paper')
    if (!feedback) return
    const first = feedback.getBoundingClientRect().top
    const overflow = root.getBoundingClientRect().bottom + 18 - bounds.bottom
    // Keep the explanation and rating controls together. Tall answers start at the first line.
    const delta = Math.min(first - top, Math.max(0, overflow))
    if (Math.abs(delta) > 1)
      scroller.scrollBy({
        top: delta,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
  }, [index, chosen, flipped])
  const last = index === count - 1
  const result = totals(marks)
  const [round, resetRound] = useReducer((n: number) => n + 1, 0)
  const restart = (review?: number[]) => {
    onReset?.()
    scope(review)
    resetRound()
    dispatch({ type: 'restart' })
  }
  const prev = () => dispatch({ type: 'previous' })
  const next = () => dispatch({ type: 'skip' })
  const flip = () => dispatch({ type: 'flip' })
  function rate(remembered: boolean) {
    if (!card || card.type !== 'vocab' || !flipped) return
    onMark?.(originalIndex, remembered)
    dispatch({ type: 'rate', remembered })
  }
  function choose(choice: string) {
    if (!card || card.type !== 'mcq' || chosen) return
    onMark?.(originalIndex, choice === card.answer)
    dispatch({ type: 'choose', choice, answer: card.answer })
  }

  useEffect(() => {
    function keyDown(e: KeyboardEvent) {
      if (
        !card ||
        e.repeat ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.defaultPrevented ||
        document.querySelector('dialog[open]')
      )
        return
      const target = e.target as HTMLElement
      if (target.closest('input,select,textarea,[contenteditable=true],.utility-window,[role=dialog]')) return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        prev()
      }
      if (e.key === 'ArrowRight') {
        if (card.type === 'mcq' && chosen) {
          e.preventDefault()
          next()
        } else if (flipped) {
          e.preventDefault()
          rate(true)
        }
      }
      if (e.key === ' ' && card.type === 'vocab' && !target.closest('button,a')) {
        e.preventDefault()
        flip()
      }
    }
    window.addEventListener('keydown', keyDown)
    return () => window.removeEventListener('keydown', keyDown)
  })
  if (!card)
    return (
      <div className="panel deck-finish" role="status">
        {pending.length ? <RotateCw size={43} className="deck-pending" /> : <CircleCheck size={46} />}
        <h2>
          {pending.length
            ? zh
              ? '还有 ' + pending.length + ' 张值得再练'
              : pending.length + (pending.length === 1 ? ' card to revisit' : ' cards to revisit')
            : zh
              ? '本组练习完成'
              : 'Deck complete'}
        </h2>
        <div className="cluster">
          <div>
            <b>{result.correct}</b>
            {zh ? '记住了' : 'Remembered'}
          </div>
          <div>
            <b>{result.wrong}</b>
            {zh ? '需复习' : 'Review again'}
          </div>
          {skipped > 0 && (
            <div>
              <b>{skipped}</b>
              {zh ? '已跳过' : 'Skipped'}
            </div>
          )}
          <div>
            <b>{result.accuracy === null ? '—' : result.accuracy + '%'}</b>
            {skipped ? (zh ? '已答正确率' : 'Of attempted') : zh ? '本次正确率' : 'Session accuracy'}
          </div>
        </div>
        <div className="deck-again">
          {pending.length > 0 ? (
            <Button className="primary" onClick={() => restart(pending)}>
              <RotateCw size={16} />
              {zh
                ? '只练待复习的 ' + pending.length + ' 张'
                : 'Review ' + pending.length + (pending.length === 1 ? ' card' : ' cards')}
            </Button>
          ) : (
            !sample && (
              <Link className="btn primary" href={courseUrl(courseId, 'quiz') + '&mode=practice'}>
                {zh ? '做随堂练习' : 'Try a practice quiz'}
                <ArrowRight size={16} />
              </Link>
            )
          )}
          <Button onClick={() => restart()} className={sample && !pending.length ? 'primary' : 'tinted'}>
            <RotateCcw size={16} />
            {subset || pending.length
              ? zh
                ? '全部重练'
                : 'Restart all'
              : zh
                ? '再练一次'
                : 'Practice again'}
          </Button>
        </div>
      </div>
    )
  return (
    <div className="study-deck" ref={deck}>
      {subset && (
        <div className="deck-subset spread">
          <span>
            {zh
              ? '待复习 · 原组第 ' + (originalIndex + 1) + ' 张'
              : 'Review · Original card ' + (originalIndex + 1)}
          </span>
          <button className="action-link" type="button" onClick={() => restart()}>
            {zh ? '练习整组' : 'Full deck'}
          </button>
        </div>
      )}
      <div className="deck-overview">
        <div className="deck-track">
          <span aria-live="polite">
            {index + 1} / {count}
          </span>
          <progress
            className="meter"
            aria-label={zh ? '闪卡进度' : 'Card progress'}
            max={count}
            value={index + 1}
          />
          <Tool label={zh ? '重新开始' : 'Restart'} onClick={() => restart(subset)}>
            <RotateCcw size={17} />
          </Tool>
        </div>
        {!sample && (
          <TranslatablePanel
            compact
            courseId={courseId}
            texts={card.type === 'mcq' ? [card.question, ...card.options] : [card.front]}
          />
        )}
      </div>
      <div className="panel deck-paper" key={round + ':' + index}>
        {card.type === 'vocab' ? (
          <TermCard card={card} flipped={flipped} flip={flip} courseId={courseId} />
        ) : (
          <div className="deck-mcq">
            <span className="pill violet">{zh ? '选择题' : 'Multiple choice'}</span>
            <h2>
              <StudyText text={card.question} />
            </h2>
            <div className="choices">
              {card.options.map((option, i) => {
                const label = String.fromCharCode(65 + i)
                const correct = chosen && label === card.answer
                const wrong = chosen === label && !correct
                return (
                  <button
                    type="button"
                    key={i}
                    onClick={() => choose(label)}
                    disabled={!!chosen}
                    className={correct ? 'correct' : wrong ? 'wrong' : ''}
                  >
                    <b>{label}</b>
                    <span>
                      <StudyText text={option} />
                    </span>
                    {correct ? <Check size={18} /> : wrong ? <X size={18} /> : null}
                  </button>
                )
              })}
            </div>
            {chosen && (
              <Notice tone={chosen === card.answer ? 'success' : 'warning'}>
                <strong>
                  {chosen === card.answer
                    ? zh
                      ? '回答正确'
                      : 'Correct'
                    : zh
                      ? '正确答案'
                      : 'Correct answer'}
                </strong>
                <ChoiceAnswer
                  courseId={courseId}
                  letter={card.answer}
                  option={card.options[card.answer.charCodeAt(0) - 65]}
                />
                {card.explanation && <AnswerPair courseId={courseId} text={card.explanation} />}
              </Notice>
            )}
          </div>
        )}
      </div>
      <div className="deck-buttons">
        <Button onClick={prev} disabled={index === 0}>
          <ArrowLeft size={16} />
          {zh ? '上一张' : 'Previous'}
        </Button>
        {card.type === 'vocab' ? (
          flipped ? (
            <div className="cluster">
              <Button onClick={() => rate(false)}>
                <X size={16} />
                {zh ? '没记住' : 'Again'}
              </Button>
              <Button className="primary" onClick={() => rate(true)}>
                <Check size={16} />
                {zh ? '记住了' : 'Got it'}
              </Button>
            </div>
          ) : (
            <Button className="primary" onClick={flip}>
              {zh ? '查看答案' : 'Show answer'} <RotateCw size={16} />
            </Button>
          )
        ) : (
          <Button onClick={next} className={chosen ? 'primary' : ''}>
            {chosen ? (last ? (zh ? '完成' : 'Finish') : zh ? '下一张' : 'Next') : zh ? '跳过' : 'Skip'}{' '}
            <ArrowRight size={16} />
          </Button>
        )}
      </div>
    </div>
  )
}
