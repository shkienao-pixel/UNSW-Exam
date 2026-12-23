import type { Course } from '@/lib/types'

// A course keeps its cover when another course is enrolled or filtered out.
export function coverFor(course: Pick<Course, 'code' | 'name'>) {
  const code = course.code.replace(/[^a-z0-9]/gi, '').toUpperCase()
  const subject = code + ' ' + course.name
  if (/COMP9517|computer vision|photography|optics|图像处理|计算机视觉|光学/i.test(subject))
    return { icon: '/course-optics.svg', artwork: 'vision', palette: 0 }
  if (
    /COMP(9417|9444|3411|6714|9414)|\b(machine learning|neural networks?|artificial intelligence|deep learning|data mining)\b|深度学习|神经网络|机器学习|人工智能/i.test(
      subject,
    )
  )
    return { icon: '/course-network.svg', artwork: 'learning', palette: 1 }
  if (
    /COMP(9024|9311|3311|9313|2521)|\b(data structures?|algorithms?|databases?|database systems?)\b|数据结构|数据库|算法/i.test(
      subject,
    )
  )
    return { icon: '/course-layers.svg', artwork: 'data', palette: 2 }
  const palette = Array.from(code).reduce((total, char) => total + char.charCodeAt(0), 0) % 4
  return { icon: '/course-pages.svg', artwork: 'paper', palette }
}
