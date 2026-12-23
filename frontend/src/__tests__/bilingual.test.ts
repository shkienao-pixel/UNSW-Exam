import { describe, expect, it, vi } from 'vitest'
import {
  splitAnswer,
  missingPart,
  pairText,
  readableText,
  validTranslation,
} from '@/features/bilingual/parts'
import { TranslationStore } from '@/features/bilingual/translator'
import { mistakePayload, savedChoice, type ChoiceCard } from '@/features/flashcards/deck'
import { sampleDeck } from '@/features/flashcards/sample'

describe('English and Chinese solutions', () => {
  it('reads old marking receipts in both orders, including their original markdown', () => {
    const en = 'Use the **median**.',
      zh = '使用中位数。'
    for (const value of [
      pairText(en, zh),
      '【中文解析】' + zh + '\n[English Analysis] ' + en,
      'English: ' + en + '\n中文：' + zh,
      '## English\n' + en + '\n## 中文\n' + zh,
      en + '\n\n' + zh,
    ]) {
      const parts = splitAnswer(value)
      expect(parts).toEqual({ en, zh })
      expect(missingPart(parts)).toBeUndefined()
      expect(readableText(parts)).toBe(pairText(en, zh))
    }
  })
  it('preserves code fences, identifiers, units and answer letters', () => {
    const code = '```py\nprint("【中文】")\n```'
    const english = 'Here is the code.\n' + code
    expect(splitAnswer(pairText(english, '示例代码。')).en).toBe(english)
    for (const value of [
      'B',
      '1.5 kg',
      '42',
      '$x^2$',
      '`Sobel(x)`',
      code,
      'A, C',
      'O(V+E)',
      'Θ(n log n)',
      'Ω(n²)',
    ]) {
      expect(splitAnswer(value)).toEqual({ shared: value })
    }
    for (const expression of [
      'w = (4, 4), t = 8',
      '5x⁴ + 16x³ − 9x² − 36x',
      'F(-u,-v) = F*(u,v)',
      'P(y=1|x)=0.9',
    ]) {
      expect(splitAnswer(expression)).toEqual({ shared: expression })
    }
    expect(missingPart(splitAnswer('P = 0.5, predict class 1'))?.target).toBe('zh')
    expect(missingPart(splitAnswer('对图像应用 Sobel operator。'))?.target).toBe('en')
    expect(missingPart(splitAnswer('【English】 The median is robust. 【中文】'))?.target).toBe('zh')
    expect(splitAnswer('正确答案是 B')).toMatchObject({ en: 'The correct answer is B.' })
    expect(validTranslation('Unchanged phrase', 'zh')).toBe(false)
    expect(validTranslation('原文', 'en')).toBe(false)
  })
  it('keeps self-contained new choice mistakes while preserving the original scoring key', () => {
    const card: ChoiceCard = {
      type: 'mcq',
      question: 'Which?',
      options: ['A', 'Median'],
      answer: 'B',
      explanation: pairText('Resists noise', '不易受噪声影响'),
    }
    const row = mistakePayload(card, 4, 2)
    expect(row.card_index).toBe(2)
    expect(savedChoice(row.card_back)).toEqual({
      letter: 'B',
      option: 'Median',
      explanation: card.explanation,
    })
    expect(savedChoice('B')).toBeUndefined()
    expect(card.answer).toBe('B')
  })
  it('does not need a network request for any of the guest examples', () => {
    for (const card of sampleDeck()) {
      const lines =
        card.type === 'vocab' ? [card.front, card.back] : [card.question, ...card.options, card.explanation!]
      for (const text of lines)
        expect(splitAnswer(text)).toMatchObject({ en: expect.any(String), zh: expect.any(String) })
    }
  })
})

describe('on-demand translation batches', () => {
  const tick = async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  }
  it('coalesces a render, caches only in the current account and separates courses and targets', async () => {
    const translate = vi.fn(async (_id: string, texts: string[], target: string) =>
      texts.map((t) => (target === 'zh' ? t + ' 的解释' : 'Explanation')),
    )
    const store = new TranslationStore(translate)
    const listens = [
      ['a', 'zh', 'Mean'],
      ['a', 'zh', 'Median'],
      ['a', 'zh', 'Median'],
      ['b', 'zh', 'Mean'],
      ['a', 'en', '中位数'],
    ] as const
    const stop = listens.map(([id, lang, text]) => store.listen(id, lang, text, () => {}))
    await tick()
    expect(translate).toHaveBeenCalledTimes(3)
    expect(translate.mock.calls[0].slice(0, 3)).toEqual(['a', ['Mean', 'Median'], 'zh'])
    expect(store.read('a', 'zh', 'Mean')).toBe('Mean 的解释')
    stop.forEach((end) => end())
    store.listen('a', 'zh', 'Mean', () => {})
    await tick()
    expect(translate).toHaveBeenCalledTimes(3)
    expect(new TranslationStore(translate).read('a', 'zh', 'Mean')).toBeUndefined()
  })
  it('cancels before dispatch and aborts only after the last shared listener leaves', async () => {
    const signals: AbortSignal[] = []
    const store = new TranslationStore((_c, _t, _l, signal) => {
      signals.push(signal)
      return new Promise(() => {})
    })
    store.listen('a', 'zh', 'Early', () => {})()
    await tick()
    expect(signals).toHaveLength(0)
    const first = store.listen('a', 'zh', 'Late', () => {})
    const second = store.listen('a', 'zh', 'Late', () => {})
    await tick()
    first()
    expect(signals[0].aborted).toBe(false)
    second()
    expect(signals[0].aborted).toBe(true)
  })
  it('retries missing content once, ignores an old response after a switch and rejects wrong-language echoes', async () => {
    let complete: (value: string[]) => void = () => {}
    const translate = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<string[]>((r) => {
            complete = r
          }),
      )
      .mockResolvedValueOnce(['Edges'])
      .mockResolvedValueOnce(['边缘'])
    const store = new TranslationStore(translate)
    const old = store.listen('a', 'zh', 'Edges', () => {})
    await tick()
    old()
    store.listen('a', 'zh', 'Edges', () => {})
    await tick()
    expect(store.read('a', 'zh', 'Edges')).toBeNull()
    store.retry('a', 'zh', 'Edges')
    store.retry('a', 'zh', 'Edges')
    await tick()
    complete(['过时的结果'])
    await tick()
    expect(store.read('a', 'zh', 'Edges')).toBe('边缘')
    expect(translate).toHaveBeenCalledTimes(3)
  })
})
