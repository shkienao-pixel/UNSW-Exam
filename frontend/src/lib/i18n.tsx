'use client'

import { createContext, useContext, useState, useEffect } from 'react'
import type { ReactNode } from 'react'

export type Lang = 'zh' | 'en'

// Navigation copy is shared. Module-specific text lives alongside each screen.
const dict = {
  all_courses: { zh: '所有课程', en: 'All Courses' },
  dashboard: { zh: '课程总览', en: 'Overview' },
  my_courses: { zh: '我的课程', en: 'My Courses' },
  course_404: { zh: '课程不存在', en: 'Course not found' },
  library: { zh: '资料库', en: 'Library' },
  files: { zh: '课程资料库', en: 'Course library' },
  flashcards: { zh: '闪卡', en: 'Flashcards' },
  quiz: { zh: '真题与模拟考', en: 'Exams' },
  mistakes: { zh: '错题本', en: 'Mistakes' },
  planner: { zh: '考试计划', en: 'Planner' },
  knowledge_summary: { zh: '知识摘要', en: 'Knowledge' },
  classroom: { zh: '互动课堂', en: 'Classroom' },
  logout: { zh: '退出登录', en: 'Logout' },
} as const

export type TranslationKey = keyof typeof dict

// ── Context ───────────────────────────────────────────────────────────────────

interface LangContextValue {
  lang: Lang
  setLang: (l: Lang) => void
  t: (key: TranslationKey) => string
}

const LangCtx = createContext<LangContextValue>({
  lang: 'zh',
  setLang: () => {},
  t: (k) => dict[k].zh,
})

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>('zh')

  useEffect(() => {
    const saved = localStorage.getItem('ui_lang')
    if (saved === 'zh' || saved === 'en') setLangState(saved)
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
  }, [lang])

  function setLang(l: Lang) {
    setLangState(l)
    localStorage.setItem('ui_lang', l)
  }

  const t = (key: TranslationKey): string => dict[key][lang]

  return <LangCtx.Provider value={{ lang, setLang, t }}>{children}</LangCtx.Provider>
}

export function useLang() {
  return useContext(LangCtx)
}
