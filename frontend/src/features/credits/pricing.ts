import type { Lang } from '@/lib/i18n'

export const rates = {
  gen_ask: 20,
  unlock_upload: 50,
  exam_submit: 50,
  enroll_course: 100,
  gen_flashcards: 100,
  gen_quiz: 100,
  gen_exam_mock: 100,
  exam_past_unlock: 150,
  gen_plan: 200,
  gen_classroom: 300,
  unlock_summary: 300,
  unlock_outline: 300,
} as const
export type Charge = keyof typeof rates

export function price(action: Charge, lang: Lang) {
  return rates[action] + (lang === 'zh' ? ' 积分' : ' credits')
}

export const packages = [
  { id: '1000', amount: 1000, cents: 990 },
  { id: '3000', amount: 3000, cents: 2490 },
  { id: '7000', amount: 7000, cents: 4990 },
] as const
export type PackageId = (typeof packages)[number]['id']

const names: Record<string, [string, string]> = {
  gen_ask: ['AI 问答', 'AI question'],
  unlock_upload: ['解锁一份资料', 'File access'],
  unlock_all: ['批量解锁资料', 'Batch file access'],
  gen_flashcards: ['生成一组闪卡', 'Flashcard set'],
  gen_quiz: ['生成一组随堂练习', 'Practice quiz'],
  gen_plan: ['解锁考试计划', 'Exam plan'],
  enroll_course: ['加入一门课程', 'Course enrollment'],
  exam_past_unlock: ['解锁一份真题', 'Past paper'],
  exam_submit: ['提交一份试卷批改', 'Exam grading'],
  gen_exam_mock: ['生成一份模拟卷', 'Mock exam'],
  gen_classroom: ['生成互动课堂', 'Interactive class'],
  unlock_summary: ['解锁知识总结', 'Study guide'],
  unlock_outline: ['解锁复习大纲', 'Revision outline'],
  gen_summary: ['生成知识总结', 'Study guide generation'],
  gen_outline: ['生成复习大纲', 'Outline generation'],
  welcome_bonus: ['新用户奖励', 'Welcome bonus'],
  artifact_approved: ['资料通过审核', 'File approved'],
  feedback_adopted: ['反馈被采纳', 'Feedback accepted'],
  admin_grant: ['管理员调整', 'Balance adjustment'],
  purchase: ['积分充值', 'Purchase'],
  refund: ['积分退回', 'Refund'],
}
export function transactionName(type: string, lang: Lang) {
  return names[type]?.[lang === 'zh' ? 0 : 1] ?? type
}
export function displayAmount(cents: number) {
  return 'A$' + (cents / 100).toFixed(2)
}
