export const reviewShortcut = [
  '改英文试答',
  'Review my English',
  '请检查概念和英文表达。给出考试版英文，用中文解释改法。',
  'Check my reasoning and English. Explain edits in Chinese.',
]

export function reviewPrompt(question: string, draft: string, zh: boolean) {
  return [
    reviewShortcut[zh ? 2 : 3],
    (zh ? '原题 · ' : 'Question · ') + question.trim(),
    (zh ? '我的试答 · ' : 'My answer · ') + draft.trim(),
  ].join('\n\n')
}
