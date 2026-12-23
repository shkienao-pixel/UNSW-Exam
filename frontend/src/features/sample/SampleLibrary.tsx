'use client'
import Link from 'next/link'
import { ArrowRight, ChevronRight, Layers3, ListChecks, CalendarCheck } from 'lucide-react'
import { PageHead } from '@/design/ui'
import { useLang } from '@/lib/i18n'
import { courseUrl } from '@/lib/navigation'
import type { Course } from '@/lib/types'
import { SampleReader } from './SampleReader'
import './sample.css'

export function SampleLibrary({ course }: { course: Course }) {
  const { lang, t } = useLang()
  const zh = lang === 'zh'
  return (
    <>
      <PageHead title={t('library')} detail={course.code + ' · Computer Vision · 计算机视觉'} />
      <section className="sample-lab panel">
        <div>
          <span className="sample-label">
            {zh ? '示例讲义 · 第 2 周' : 'Sample lab · Week 2'}　PDF · {zh ? '2 页' : '2 pages'}
          </span>
          <h2 lang="en">The Sobel operator</h2>
          <p lang="zh-CN">用 Sobel 算子判断边缘方向</p>
          <p className="fine">
            {zh
              ? '图里的边缘是竖直的，为什么箭头却指向右边？'
              : 'The edge is vertical. Why do the arrows point to the right?'}
          </p>
          <SampleReader courseId={course.id} />
        </div>
        <div className="sample-diagram" aria-hidden="true">
          <div>
            <ArrowRight />
            <ArrowRight />
            <ArrowRight />
          </div>
          <div>
            <ArrowRight />
            <ArrowRight />
            <ArrowRight />
          </div>
        </div>
      </section>
      <div className="panel sample-steps">
        {[
          {
            title: zh ? '双语闪卡' : 'Bilingual flashcards',
            subtitle: zh ? '合上讲义，用英文试答' : 'Recall the concept in English',
            Icon: Layers3,
            href: courseUrl(course.id),
          },
          {
            title: zh ? '随堂练习' : 'Practice quiz',
            subtitle: zh ? '答完回看原页，重练错题' : 'Review the cited page and retry mistakes',
            Icon: ListChecks,
            href: courseUrl(course.id, 'quiz') + '&mode=practice',
          },
          {
            title: zh ? '考前复习' : 'Exam review',
            subtitle: zh ? '按顺序检查掌握情况' : 'Check off each revision task',
            Icon: CalendarCheck,
            href: courseUrl(course.id, 'planner'),
          },
        ].map(({ title, subtitle, Icon, href }) => (
          <Link href={href} key={href} prefetch={false}>
            <span className="sample-symbol">
              <Icon size={20} />
            </span>
            <span>
              <strong>{title}</strong>
              <small>{subtitle}</small>
            </span>
            <ChevronRight size={17} />
          </Link>
        ))}
      </div>
      <div className="spread sample-account">
        <p className="fine">
          {zh
            ? '登录并选课后，可查看完整资料库和上传自己的讲义。'
            : 'Sign in and enroll to access course files or upload your own.'}
        </p>
        <Link className="action-link" href="/register" prefetch={false}>
          {zh ? '注册账号' : 'Sign up'} <ArrowRight size={15} />
        </Link>
      </div>
    </>
  )
}
