import type { Card } from './deck'
import { pairText } from '@/features/bilingual/parts'

// Public Week 2 lab only. These cards have no server-side output or mark IDs.
export function sampleDeck(): Card[] {
  return [
    {
      type: 'vocab',
      front: pairText('What does the Sobel operator estimate?', 'Sobel 算子估计的是什么？'),
      back: pairText(
        'Sobel estimates the first derivatives of image intensity in the x and y directions. The gradient magnitude indicates edge strength.',
        'Sobel 算子近似计算图像亮度沿 x 和 y 方向的一阶偏导数。梯度幅值反映边缘强度。',
      ),
    },
    {
      type: 'mcq',
      question: pairText(
        'At a vertical edge, the left side is darker than the right. Where does the intensity gradient point?',
        '一条竖直边缘左暗右亮，亮度梯度指向哪里？',
      ),
      options: [
        pairText('Up', '向上'),
        pairText('Right', '向右'),
        pairText('Down', '向下'),
        pairText('Left', '向左'),
      ],
      answer: 'B',
      explanation: pairText(
        'The gradient points across the edge towards higher intensity. Here the brighter side is on the right.',
        '梯度垂直于边缘，指向亮度升高的方向。右边更亮，所以梯度向右。',
      ),
    },
    {
      type: 'vocab',
      front: pairText(
        'Why is the gradient perpendicular to an edge of constant intensity?',
        '为什么梯度垂直于等亮度边缘？',
      ),
      back: pairText(
        'Intensity does not change along a level curve, so the directional derivative along its tangent is zero. A nonzero gradient is therefore perpendicular to that tangent.',
        '沿等亮度曲线移动时亮度不变，因此切向方向导数为零。非零梯度与该切线垂直。',
      ),
    },
  ]
}
