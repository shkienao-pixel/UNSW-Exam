import type { Card } from './deck'
import { pairText } from '@/features/bilingual/parts'

// Read-only examples for the empty COMP9517 guest library. Never assigned a server output ID.
export function sampleDeck(): Card[] {
  const zh: Card[] = [
    {
      type: 'vocab',
      front: '卷积核为什么能检测边缘？',
      back: '边缘两边的像素亮度往往差异明显。用方向相反的权重计算两侧的亮度差，就能突出变化剧烈的区域。',
    },
    {
      type: 'mcq',
      question: '一张照片有很多孤立的亮点和暗点，哪种滤波通常更适合去除这种椒盐噪声？',
      options: ['均值滤波', '中值滤波', '锐化滤波', '高通滤波'],
      answer: 'B',
      explanation: '中值滤波用邻域的中位数替换中心像素，少量极端亮度值对它影响较小。',
    },
    {
      type: 'vocab',
      front: '什么是图像分割？',
      back: '把图像划分成有意义的区域。例如在道路照片中，给行人、车辆和道路的像素分别标上类别。',
    },
  ]
  const en: Card[] = [
    {
      type: 'vocab',
      front: 'How does a kernel detect edges?',
      back: 'Opposite weights on either side of the kernel measure the difference in intensity across a boundary.',
    },
    {
      type: 'mcq',
      question: 'Which filter is usually best for isolated salt-and-pepper noise?',
      options: ['Mean', 'Median', 'Sharpening', 'High-pass'],
      answer: 'B',
      explanation: 'A few extreme pixel values have little effect on the median of a neighborhood.',
    },
    {
      type: 'vocab',
      front: 'What is image segmentation?',
      back: 'Dividing an image into meaningful regions, such as labeling pixels as pedestrians, cars and road.',
    },
  ]

  return en.map((row, i): Card => {
    const other = zh[i]
    if (row.type === 'vocab' && other.type === 'vocab')
      return { ...row, front: pairText(row.front, other.front), back: pairText(row.back, other.back) }
    if (row.type === 'mcq' && other.type === 'mcq')
      return {
        ...row,
        question: pairText(row.question, other.question),
        options: row.options.map((v, j) => pairText(v, other.options[j])),
        explanation: pairText(row.explanation!, other.explanation!),
      }
    throw new Error('Mismatched local examples')
  })
}
