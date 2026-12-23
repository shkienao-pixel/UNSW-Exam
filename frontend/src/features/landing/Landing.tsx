'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { BookScene } from './BookScene'
import {
  CalendarCheck,
  ChevronRight,
  Files,
  MessageCircleMore,
  NotebookPen,
  SquareCheckBig,
  Plus,
} from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { useLang } from '@/lib/i18n'
import { Button, LanguageButton, Notice } from '@/design/ui'
import ExamMasterLogo from '@/components/ExamMasterLogo'
import { StudySample } from './StudySample'
import './landing.css'

export default function Landing({ intro = false }: { intro?: boolean }) {
  const { guestLogin, user, role, loading } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { lang } = useLang()
  const router = useRouter()
  const l = (zh: string, en: string) => (lang === 'zh' ? zh : en)
  useEffect(() => {
    if (!intro && !loading && user && role !== 'guest') router.replace('/dashboard')
  }, [user, role, router, loading, intro])
  // Account screens should not compete with the cover on a cold mobile visit.
  function accountLink(href: '/login' | '/register') {
    const warm = () => router.prefetch(href)
    return { href, prefetch: false, onMouseEnter: warm, onFocus: warm }
  }
  async function explore() {
    setBusy(true)
    setError('')
    try {
      if (!user) await guestLogin()
      router.push('/dashboard')
    } catch {
      setError(l('示例课程暂时无法打开，请稍后重试。', 'The guest course is unavailable. Please try again.'))
      setBusy(false)
    }
  }
  const topics = [
    [
      Files,
      l('按教学周找资料', 'Find course materials'),
      l(
        '搜课号、周次或文件名，找到对应的讲义、实验和真题。',
        'Keep lecture slides, tutorials and papers with their course.',
      ),
    ],
    [
      MessageCircleMore,
      l('带着问题读课件', 'Ask about your course'),
      l(
        '选中不懂的地方，或发一张截图，接着聊下去。',
        'Ask follow-up questions about a passage or upload a screenshot.',
      ),
    ],
    [
      SquareCheckBig,
      l('做一套模拟卷', 'Take a mock exam'),
      l(
        '练习选择题和简答题，交卷后逐题查看批改与解析。',
        'Practice multiple-choice and written answers, then review your feedback.',
      ),
    ],
    [
      NotebookPen,
      l('回看错题', 'Learn from mistakes'),
      l('把易错点记进笔记，理解后标为已掌握。', 'Keep notes beside your mistakes and mark them as mastered.'),
    ],
    [
      CalendarCheck,
      l('安排考前复习', 'Plan your study'),
      l(
        '根据考试日期查看每天的知识点和真题任务。',
        'Use the exam date to pace daily topics and past papers.',
      ),
    ],
  ] as const
  const faq = [
    [
      l('可以先试用吗？', 'Can I try it first?'),
      '可以。访客可以体验 COMP9517 示例课程。上传自己的资料需要注册账号。',
      'Yes. Explore COMP9517 as a guest. Register to upload your own materials.',
    ],
    [
      l('注册需要什么？', 'What do I need to register?'),
      '用邀请码和邮箱注册，再填写邮件中的验证码。',
      'Use your email and an invitation code. Check your inbox for a verification code.',
    ],
    [
      l('积分如何使用？', 'How do credits work?'),
      '选课、解锁资料和部分 AI 功能会使用积分。登录后可在积分中心查看费用和每一笔记录。',
      'Enrollment, material unlocks and AI tools use credits. View costs and transactions in Credits.',
    ],
  ] as const
  return (
    <div className="landing">
      <header className="site-nav">
        <div>
          <Link prefetch={false} href="/" aria-label="Exam Master">
            <ExamMasterLogo height={32} />
          </Link>
          {!intro && (
            <nav>
              <a href="#study">{l('闪卡体验', 'Flashcards')}</a>
              <a href="#tools">{l('学习工具', 'Study tools')}</a>
              <a href="#faq">{l('常见问题', 'FAQ')}</a>
            </nav>
          )}
          <div className="cluster">
            <LanguageButton />
            <Link {...accountLink('/login')} className="btn small">
              {l('登录', 'Sign in')}
            </Link>
          </div>
        </div>
      </header>
      <main>
        <section className="book-hero" lang={lang}>
          <div className="hero-copy">
            <h1>
              {l('用中文理解，', 'Understand in Chinese. ')}
              <span>{l('用英文作答。', 'Answer in English.')}</span>
            </h1>
            <p>
              {lang === 'zh' ? (
                <>
                  用讲义练闪卡，做历年真题。
                  <br className="mobile-break" />
                  答完再对照英文范例和中文解析。
                </>
              ) : (
                'Practise with lecture notes and past papers. Review model answers in English and Chinese.'
              )}
            </p>
            <div className="hero-actions">
              {intro ? (
                <Link className="btn primary large" href="/">
                  {l('开始探索', 'Explore')} <ChevronRight size={17} />
                </Link>
              ) : (
                <Button className="primary large" disabled={loading} onClick={explore} busy={busy}>
                  {user ? l('继续学习', 'Resume studying') : l('体验示例课程', 'Try a sample course')}
                </Button>
              )}
              <Link className="action-link" {...accountLink('/register')}>
                {l('注册账号', 'Sign up')}
                <ChevronRight size={17} />
              </Link>
            </div>
            <Notice>{error}</Notice>
          </div>
          <BookScene intro={intro} />
        </section>
        {!intro && (
          <>
            <section className="try-section" id="study">
              <div>
                <div className="sample-copy">
                  <span className="overline">{l('互动示例 · 闪卡', 'Interactive sample · Flashcards')}</span>
                  <h2>
                    {l('先看英文原题，', 'Read the question.')}
                    <br />
                    {l('再对照双语答案。', 'Check both languages.')}
                  </h2>
                  <p>
                    {l(
                      '试着用英文回答。翻面看英文怎么写，再用中文检查有没有漏掉关键步骤。',
                      'Try an answer in English. Turn the card to check your wording and revisit the concept in Chinese.',
                    )}
                  </p>
                </div>
                <StudySample />
              </div>
            </section>
            <section className="tools-section" id="tools">
              <h2>{l('从第一节课，到考试那天。', 'From lecture one to exam day.')}</h2>
              <div>
                {topics.map(([Icon, title, body]) => (
                  <article key={title}>
                    <Icon size={30} />
                    <h3>{title}</h3>
                    <p>{body}</p>
                  </article>
                ))}
              </div>
            </section>
            <section className="faq-section" id="faq">
              <h2>{l('常见问题', 'Questions, answered.')}</h2>
              {faq.map(([q, chinese, english]) => (
                <details key={q}>
                  <summary>
                    {q}
                    <Plus size={20} />
                  </summary>
                  <p lang="en">{english}</p>
                  <p lang="zh">{chinese}</p>
                </details>
              ))}
            </section>
          </>
        )}
      </main>
      {!intro && (
        <footer>
          <ExamMasterLogo height={26} />
          <Link className="action-link" {...accountLink('/login')}>
            {l('登录', 'Sign in')}
            <ChevronRight size={16} />
          </Link>
        </footer>
      )}
    </div>
  )
}
