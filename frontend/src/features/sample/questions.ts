import { pairText } from '@/features/bilingual/parts'
import type { QuizItem } from '@/features/exams/practiceSet'

// Independent practice drawn from the two diagrams in our public lab.
export const labQuestions: QuizItem[] = [
  {
    question: pairText(
      'Which statement about the Sobel responses is true at an ideal vertical step edge?',
      '在理想的竖直阶跃边缘处，哪项对 Sobel 响应的描述正确？',
    ),
    options: [
      pairText('The y component has greater magnitude', 'y 方向分量的绝对值更大'),
      pairText('The x component has greater magnitude', 'x 方向分量的绝对值更大'),
      pairText('Both are zero', '两者都为零'),
      pairText('Both are equal and nonzero', '两者相等且不为零'),
    ],
    answer: 'B',
    explanation: pairText(
      'Intensity changes across the edge in the horizontal x direction. Along the vertical y direction it is constant, so the y response is zero.',
      '亮度沿水平方向 x 穿过边缘时发生变化，沿竖直方向 y 则保持不变，所以 y 方向的响应为零。',
    ),
    source_page: 1,
  },
  {
    question: pairText(
      'A horizontal edge is brighter above and darker below. Which way does the intensity gradient point?',
      '一条水平边缘上亮下暗，亮度梯度指向哪里？',
    ),
    options: [
      pairText('Down', '向下'),
      pairText('Left', '向左'),
      pairText('Up', '向上'),
      pairText('Right', '向右'),
    ],
    answer: 'C',
    explanation: pairText(
      'The gradient is normal to the horizontal edge and points towards increasing intensity. The brighter region is above, so the gradient points up.',
      '梯度垂直于水平边缘，指向亮度增加的一侧。上方更亮，所以梯度向上。',
    ),
    source_page: 2,
  },
  {
    question: pairText(
      'For equal kernel scaling, the Sobel responses are Gx = 3 and Gy = 4. What is the Euclidean gradient magnitude?',
      '两个 Sobel 核采用相同的缩放比例，响应为 Gx = 3、Gy = 4。梯度的欧氏长度是多少？',
    ),
    options: ['1', '7', '25', '5'],
    answer: 'D',
    explanation: pairText(
      'The gradient magnitude is $\\sqrt{G_x^2 + G_y^2} = \\sqrt{3^2 + 4^2} = 5$. Adding the absolute values gives a different measure, 7.',
      '梯度幅值为 $\\sqrt{G_x^2 + G_y^2} = \\sqrt{3^2 + 4^2} = 5$。把两个分量的绝对值相加会得到另一种度量，结果是 7。',
    ),
    source_page: 1,
  },
]
