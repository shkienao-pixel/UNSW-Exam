'use client'

import { useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Layers, RotateCw } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { Tool } from '@/design/ui'

const examples = [
  {
    subject: 'Machine Learning · 机器学习',
    term: 'Overfitting',
    question: ['什么是过拟合？', 'What is overfitting?'],
    answer: [
      '模型把训练数据中的噪声也学了进去，在训练集上表现很好，遇到新数据却容易出错。',
      'A model learns the noise in its training data and performs poorly on new examples.',
    ],
  },
  {
    subject: 'Computer Vision · 计算机视觉',
    term: 'Convolution',
    question: ['卷积核如何检测边缘？', 'How can a convolution kernel detect edges?'],
    answer: [
      '卷积核比较相邻像素区域的亮度。明暗变化越剧烈，边缘检测核的响应通常越强。',
      'An edge kernel compares neighboring intensities. A sharp change produces a strong response.',
    ],
  },
  {
    subject: 'Data Structures · 数据结构',
    term: 'Binary search',
    question: ['二分查找为什么这么快？', 'Why is binary search fast?'],
    answer: [
      '有序数据中，每次比较都能排除约一半的候选项，查找次数随数据规模按对数增长。',
      'On sorted data, each comparison removes about half the remaining items, giving logarithmic search time.',
    ],
  },
]

export function StudySample() {
  const { lang } = useLang()
  const [index, setIndex] = useState(0)
  const [back, setBack] = useState(false)
  const zh = lang === 'zh'
  const card = examples[index]
  function step(delta: number) {
    setBack(false)
    setIndex((i) => (i + delta + examples.length) % examples.length)
  }
  return (
    <div className="sample-stack">
      <div className="sample-face">
        <div className="spread">
          <span className="cluster">
            <Layers size={17} />
            {card.subject}
          </span>
          <span>0{index + 1} / 03</span>
        </div>
        <button type="button" onClick={() => setBack(!back)} className="sample-question" aria-pressed={back}>
          <span className="sample-word">{card.term}</span>
          <span key={index + String(back)} aria-live="polite" className={back ? 'sample-answer' : ''}>
            <span lang="en">{(back ? card.answer : card.question)[1]}</span>
            <span lang="zh">{(back ? card.answer : card.question)[0]}</span>
          </span>
        </button>
        <div className="spread">
          <Tool onClick={() => step(-1)} label={zh ? '上一张' : 'Previous card'}>
            <ChevronLeft size={19} />
          </Tool>
          <button type="button" className="action-link" onClick={() => setBack(!back)}>
            {back ? <Check size={16} /> : <RotateCw size={15} />}
            {back ? (zh ? '返回问题' : 'View question') : zh ? '翻看答案' : 'Reveal answer'}
          </button>
          <Tool onClick={() => step(1)} label={zh ? '下一张' : 'Next card'}>
            <ChevronRight size={19} />
          </Tool>
        </div>
      </div>
    </div>
  )
}
