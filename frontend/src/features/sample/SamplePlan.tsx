'use client'
import Link from 'next/link'
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { PageHead } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { courseUrl } from '@/lib/navigation'
import type { Course } from '@/lib/types'
import './sample.css'

export default function SamplePlan({ course }: { course: Course }) {
  const zh = useLang().lang === 'zh'
  const store = 'exam:guest:sobel-plan:v1:' + course.id
  const tasks = [
    {
      key: 'read',
      title: zh ? '读讲义，找出两条边缘' : 'Read the lab and locate both edges',
      hint: zh ? '看第 1、2 页，对比梯度箭头。' : 'Compare the gradient arrows on pages 1 and 2.',
      href: courseUrl(course.id, 'resources'),
    },
    {
      key: 'cards',
      title: zh ? '不看提示，用英文解释 Sobel 算子' : 'Explain Sobel in English from memory',
      hint: zh ? '先试答，再对照中英文答案。' : 'Draft your answer before flipping each card.',
      href: courseUrl(course.id),
    },
    {
      key: 'quiz',
      title: zh ? '做随堂练习，重练错题' : 'Take the quiz and retry missed questions',
      hint: zh ? '容易混淆的地方，回到讲义原页核对。' : 'Use the cited pages to check your reasoning.',
      href: courseUrl(course.id, 'quiz') + '&mode=practice',
    },
  ]
  const [done, setDone] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(store) || '[]')
      return tasks.map((t) => t.key).filter((k) => Array.isArray(saved) && saved.includes(k))
    } catch {
      return []
    }
  })
  const [temporary, warn] = useState(false)
  function toggle(k: string) {
    const next = done.includes(k) ? done.filter((x) => x !== k) : [...done, k]
    setDone(next)
    try {
      sessionStorage.setItem(store, JSON.stringify(next))
      warn(false)
    } catch {
      warn(true)
    }
  }
  return (
    <>
      <PageHead
        title={zh ? '考前复习' : 'Exam review'}
        detail={course.code + ' · Computer Vision · 计算机视觉'}
      />
      <section className="panel sample-progress">
        <span className="sample-label">{zh ? '示例计划 · Sobel 算子' : 'Sample plan · Sobel operator'}</span>
        <h2 aria-live="polite">
          {done.length === tasks.length
            ? zh
              ? '本次复习完成'
              : 'Review complete'
            : (zh ? '已完成 ' : 'Completed ') + done.length + ' / ' + tasks.length}
        </h2>
        <progress
          className="meter"
          aria-label={zh ? '复习进度' : 'Review progress'}
          value={done.length}
          max={tasks.length}
        />
        <p className="fine">
          {temporary
            ? zh
              ? '暂时无法保存勾选，离开本页会清除。'
              : 'Checkmarks will reset when you leave this page.'
            : zh
              ? '完成后手动勾选，勾选记录只保留在此标签页。'
              : 'Check off each task as you finish. Checkmarks stay in this tab.'}
        </p>
      </section>
      <ol className="panel sample-steps">
        {tasks.map(({ key, title, hint, href }) => (
          <li key={key}>
            <label>
              <input
                type="checkbox"
                checked={done.includes(key)}
                aria-label={title}
                onChange={() => toggle(key)}
              />
            </label>
            <Link href={href} prefetch={false}>
              <span>
                <strong>{title}</strong>
                <small>{hint}</small>
              </span>
              <ChevronRight size={17} />
            </Link>
          </li>
        ))}
      </ol>
      <div className="spread sample-account">
        <span className="fine">
          {zh ? '选课后可按真实考试日期查看复习安排。' : 'Enroll to view your schedule for an actual exam.'}
        </span>
        <Link href="/register" className="action-link" prefetch={false}>
          {zh ? '注册账号' : 'Sign up'}
          <ChevronRight size={15} />
        </Link>
      </div>
    </>
  )
}
