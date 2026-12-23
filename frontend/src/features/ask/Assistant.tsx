'use client'
import { CourseScope } from '@/components/CourseTitle'
import { Picker } from '@/design/Picker'
import { courseOption, courseTitle } from '@/lib/course-names'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowUp, FileText, ImagePlus, ListChecks, Sparkles, Square, Trash2, X } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import type { Course } from '@/lib/types'
import { useLang } from '@/lib/i18n'
import { useWorkspace } from '@/features/workspace/Workspace'
import { useDock } from '@/features/windows/Dock'
import { ToolWindow } from '@/features/windows/ToolWindow'
import { Blank, Confirm, Dialog, Notice, Tool } from '@/design/ui'
import { price, rates } from '@/features/credits/pricing'
import { FilePractice } from '@/features/resources/FilePractice'
import { Attachment, Reply } from './Reply'
import SourceMenu from '@/features/sources/QuestionSources'
import { sourceFile, sourceName } from '@/features/sources/selection'
import { useThread } from './useThread'
import { ReviewForm } from './ReviewForm'
import { reviewPrompt, reviewShortcut } from './review'
import { useComposers, type Composer } from './useComposers'
import './assistant.css'

const suggestions = [
  reviewShortcut,
  [
    '逐项分析',
    'Explain options',
    '请逐项分析各选项为什么对或错。',
    'Explain why each option is right or wrong.',
  ],
  [
    '考试版解析',
    'Exam answer',
    '给出适合考试的简明答案，说明核心考点。',
    'Give a brief exam answer and the key idea.',
  ],
  [
    '只看答案',
    'Short answer',
    '直接给出答案和一句话理由。',
    'Give me the answer with a one-sentence explanation.',
  ],
  [
    '出类似题',
    'Similar problem',
    '根据这个知识点再出一道类似练习题。',
    'Create a similar practice problem on this topic.',
  ],
]
const fileSuggestions = [
  [
    '考试要点',
    'Exam points',
    '只用这份资料，总结三个考点。每点先给一句考试可写的英文，再用中文解释。',
    'Using only this file, summarise three exam points. For each, give one sentence I can use in English and explain it in Chinese.',
  ],
  [
    '术语对照',
    'Key terms',
    '提取这份资料里的关键术语，给出英文、中文和一个例句。',
    'List key terms from this file with English definitions, Chinese translations and a sentence for each.',
  ],
  [
    '考考我',
    'Quiz me',
    '请从这份资料中选一个考点，用英文问我一道题。先不要给出答案。',
    'Ask one question in English based on this file and wait for my answer.',
  ],
]
// Changing a shortcut only replaces the suggested instruction. Never erase a student's draft.
const prefixes = [...suggestions, ...fileSuggestions].flatMap((chip) => chip.slice(2))
function activeInstruction(draft: string) {
  return prefixes.find((text) => draft === text || draft.startsWith(text + '\n\n'))
}

function Conversation({ course, userId, composer }: { course: Course; userId: string; composer: Composer }) {
  const { ask } = useDock()
  const { visible, setResponding } = ask
  const { mine, balance } = useWorkspace()
  const { lang } = useLang()
  const zh = lang === 'zh'
  const { draft, file, source, pending, hasPrevious, patch, reset } = composer
  const write = (text: string) => patch({ draft: text })
  const attach = (image?: File) => patch({ file: image })
  const session = useThread(userId, course.id, courseTitle(course))
  const { busy } = session
  const fileQuestion = pending?.kind === 'file'
  const [exercise, practise] = useState<typeof pending>()
  const thread = useMemo(
    () =>
      fileQuestion
        ? session.thread.filter(
            (m, i, messages) =>
              (m.role === 'user' ? m : messages[i - 1])?.source?.selection === source.selection,
          )
        : session.thread,
    [fileQuestion, session.thread, source.selection],
  )
  const instruction = activeInstruction(draft)
  const [preview, view] = useState('')
  const [error, report] = useState('')
  const [confirm, show] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const insufficient = balance != null && balance < rates.gen_ask
  useEffect(() => {
    if (!busy) return
    setResponding(course.id)
    return () => setResponding(undefined)
  }, [busy, course.id, setResponding])
  useEffect(() => {
    report('')
    if (pending && visible) {
      follow.current = true
      const field = input.current
      if (field) {
        field.setSelectionRange(0, 0)
        field.scrollTop = 0
        if (matchMedia('(min-width:761px)').matches) field.focus({ preventScroll: true })
      }
    }
  }, [pending, visible])
  useEffect(() => {
    if (visible) {
      follow.current = true
      if (matchMedia('(min-width:761px)').matches) input.current?.focus({ preventScroll: true })
    }
  }, [visible])
  useEffect(() => {
    if (!visible || !body.current || !follow.current) return
    const container = body.current
    const last = container.lastElementChild
    // As the response grows, keep its first line on screen. Respect manual scrolling.
    if (last?.classList.contains('ask-reply')) {
      const top = last.getBoundingClientRect().top - container.getBoundingClientRect().top
      container.scrollTop = Math.min(
        container.scrollHeight - container.clientHeight,
        container.scrollTop + top - 10,
      )
    } else container.scrollTop = container.scrollHeight
  }, [thread, visible, pending])
  useEffect(() => {
    if (!input.current) return
    input.current.style.height = 'auto'
    input.current.style.height = Math.min(input.current.scrollHeight, 136) + 'px'
  }, [draft, visible])
  function suggest(chip: string[]) {
    const text = chip[zh ? 2 : 3]
    const student = instruction ? draft.slice(instruction.length + 2) : draft
    const next = chip.includes(instruction ?? '') ? student : text + '\n\n' + student
    write(next)
    input.current?.focus()
    requestAnimationFrame(() => {
      const el = input.current
      if (el?.value === next) {
        el.setSelectionRange(next.length, next.length)
        el.scrollTop = el.scrollHeight
      }
    })
  }
  function choose(image?: File) {
    if (!image) return
    if (!image.size || image.size > 10 * 1024 * 1024) {
      report(zh ? '请选择大小不超过 10 MB 的有效图片。' : 'Choose a non-empty image up to 10 MB.')
      return
    }
    if (
      !['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'].includes(image.type)
    ) {
      report(
        zh ? '请选择 JPEG、PNG、WebP、GIF 或 HEIC 图片。' : 'Choose a JPEG, PNG, WebP, GIF or HEIC file.',
      )
      return
    }
    report('')
    attach(image)
    input.current?.focus()
  }
  function submit() {
    if ((!draft.trim() && !file) || busy || insufficient) return
    follow.current = true
    if (pending?.kind === 'review') {
      void session.send(reviewPrompt(pending.question, draft, zh), undefined, source, false)
    } else {
      void session.send(
        draft.trim() || (zh ? '请分析这张图片。' : 'Please analyse this image.'),
        file,
        source,
      )
    }
    if (fileQuestion) patch({ draft: '', file: undefined })
    else reset()
    report('')
  }
  function hide() {
    show(false)
    view('')
    ask.hideAsk()
  }
  function close() {
    if (pending) reset()
    hide()
  }
  if (!visible) return null
  if (pending?.kind === 'review')
    return (
      <ToolWindow
        kind="ask"
        title={zh ? '润色英文试答' : 'Review my English'}
        icon={<Sparkles size={18} />}
        close={close}
        minimize={hide}
      >
        <ReviewForm
          course={course}
          question={pending.question}
          composer={composer}
          submit={submit}
          cancel={hasPrevious ? reset : close}
          busy={busy}
          insufficient={insufficient}
          balance={balance}
          hide={hide}
        />
      </ToolWindow>
    )
  return (
    <ToolWindow
      kind="ask"
      title={fileQuestion ? (zh ? '问这份资料' : 'Ask about this file') : zh ? 'AI 问答' : 'AI Q&A'}
      icon={<Sparkles size={18} />}
      close={close}
      minimize={hide}
      actions={
        !fileQuestion &&
        thread.length > 0 && (
          <Tool label={zh ? '清空对话' : 'Clear chat'} disabled={busy} onClick={() => show(true)}>
            <Trash2 size={16} />
          </Tool>
        )
      }
    >
      <div className="window-scope">
        {fileQuestion ? (
          <CourseScope course={course} />
        ) : (
          <Picker
            wide
            disabled={busy}
            className="scope-picker"
            trigger={<CourseScope course={course} />}
            label={zh ? '问答课程' : 'Current course'}
            value={course.id}
            onChange={(id) => ask.setCourseContext(id)}
            options={mine.map(courseOption)}
          />
        )}
        {balance != null && (
          <Link className="fine" onClick={hide} prefetch={false} href="/credits">
            {zh ? '余额 ' : 'Balance '}
            {balance.toLocaleString()}
          </Link>
        )}
      </div>
      {fileQuestion && (
        <div className="ask-document">
          <FileText size={18} aria-hidden />
          <span title={pending.name}>{pending.name}</span>
          <button type="button" disabled={busy} className="action-link" onClick={reset}>
            {hasPrevious ? (zh ? '回到原草稿' : 'Restore draft') : zh ? '退出限定' : 'Exit file'}
          </button>
        </div>
      )}
      <div
        className="window-scroll thread"
        ref={body}
        onScroll={(e) => {
          const el = e.currentTarget
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 72
        }}
      >
        {thread.length === 0 ? (
          <div className="ask-empty">
            <span>
              <Sparkles size={26} />
            </span>
            <h3>
              {fileQuestion
                ? zh
                  ? '想弄懂哪一段？'
                  : 'Which part is unclear?'
                : zh
                  ? '卡在哪一步？'
                  : 'What are you working on?'}
            </h3>
            <p>
              {fileQuestion
                ? zh
                  ? '只查这份资料。可以贴一句英文原文，或附上看不懂的截图。'
                  : 'Only this file will be searched. Paste a passage or attach a screenshot.'
                : zh
                  ? '发一道原题、截图或英文试答。先看英文解法，再用中文核对思路。'
                  : 'Paste a question, screenshot or draft. Compare the English answer with the Chinese explanation.'}
            </p>
          </div>
        ) : (
          thread.map((message, i) => {
            const prior = thread[i - 1]
            return message.role === 'user' ? (
              <div className="ask-user" key={message.id}>
                {message.source && message.source.selection !== 'all' && (
                  <small className="source-label">{sourceName(message.source, zh)}</small>
                )}
                {message.image ? (
                  <Attachment show={view} file={message.image} />
                ) : (
                  message.attached && (
                    <span className="fine">{zh ? '图片未保存在本机' : 'Image not stored'}</span>
                  )
                )}
                <p>{message.content}</p>
              </div>
            ) : (
              <Reply
                courseId={course.id}
                key={message.id}
                message={message}
                slow={session.slow}
                show={view}
                retry={
                  !busy &&
                  (message.state === 'failed' || message.state === 'stopped') &&
                  prior?.role === 'user'
                    ? () => {
                        if (!fileQuestion && prior.source && sourceFile(prior.source.selection)) {
                          ask.showAsk({
                            kind: 'file',
                            courseId: course.id,
                            artifactId: sourceFile(prior.source.selection)!,
                            name: sourceName(prior.source, zh),
                            text: prior.content,
                          })
                          if (prior.attached) report(zh ? '请重新选择图片。' : 'Please reattach the image.')
                          return
                        }
                        patch({
                          source: prior.source ?? { selection: 'all' },
                          draft: prior.content,
                          file: prior.image,
                        })
                        if (prior.attached && !prior.image)
                          report(zh ? '请重新选择图片。' : 'Please reattach the image.')
                        input.current?.focus()
                      }
                    : undefined
                }
              />
            )
          })
        )}
      </div>
      <footer className="ask-compose">
        {session.localFailure && (
          <Notice tone="warning">
            {zh ? '浏览器无法保存此对话。' : 'This conversation could not be stored locally.'}
          </Notice>
        )}
        <Notice>{error}</Notice>
        {pending && !fileQuestion && (
          <div className="ask-staged">
            <span>{zh ? '知识点提问' : 'Topic question'}</span>
            <button
              type="button"
              className="action-link"
              onClick={() => {
                reset()
                input.current?.focus()
              }}
            >
              {hasPrevious ? (zh ? '回到原草稿' : 'Restore draft') : zh ? '取消' : 'Cancel'}
            </button>
          </div>
        )}
        {insufficient ? (
          <Notice tone="warning">
            {zh ? '积分不足。' : 'Low balance. '}
            <Link onClick={hide} className="action-link" prefetch={false} href="/credits">
              {zh ? '充值积分' : 'Buy credits'}
            </Link>
          </Notice>
        ) : (
          <div className="ask-options">
            {fileQuestion ? (
              <button
                type="button"
                className="file-exercise"
                disabled={busy}
                onClick={() => practise(pending)}
              >
                <ListChecks size={16} aria-hidden />
                {zh ? '用它出题' : 'Make a set'}
              </button>
            ) : (
              <SourceMenu
                courseId={course.id}
                value={source}
                set={(value) => patch({ source: value })}
                busy={busy}
              />
            )}
            <div
              className="ask-chips"
              onScroll={(e) => {
                const el = e.currentTarget
                el.dataset.atEnd = String(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2)
              }}
            >
              {(fileQuestion ? fileSuggestions : suggestions).map((chip) => (
                <button
                  type="button"
                  key={chip[1]}
                  aria-pressed={!!instruction && chip.includes(instruction)}
                  onClick={() => suggest(chip)}
                >
                  {chip[zh ? 0 : 1]}
                </button>
              ))}
            </div>
          </div>
        )}
        {file && (
          <div className="cluster ask-file">
            <Attachment file={file} show={view} />
            <span className="fine">{file.name}</span>
            <Tool label={zh ? '移除图片' : 'Remove image'} onClick={() => attach(undefined)}>
              <X size={16} />
            </Tool>
          </div>
        )}
        <div className="ask-field">
          <input
            hidden
            ref={picker}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif"
            onChange={(e) => {
              choose(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <Tool label={zh ? '添加图片' : 'Attach image'} onClick={() => picker.current?.click()}>
            <ImagePlus size={19} />
          </Tool>
          <textarea
            ref={input}
            rows={1}
            value={draft}
            aria-label={zh ? '输入问题' : 'Question'}
            onChange={(e) => write(e.target.value)}
            placeholder={
              fileQuestion
                ? zh
                  ? '针对这份资料提问…'
                  : 'Ask about this file…'
                : zh
                  ? '提问或粘贴英文试答…'
                  : 'Ask a question or paste an answer…'
            }
            onPaste={(e) => {
              const image = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'))
              if (image) {
                e.preventDefault()
                choose(image)
              }
            }}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                matchMedia('(pointer:fine)').matches
              ) {
                e.preventDefault()
                submit()
              }
            }}
          />
          {busy ? (
            <Tool className="send stop" label={zh ? '停止生成' : 'Stop'} onClick={session.stop}>
              <Square fill="currentColor" size={13} />
            </Tool>
          ) : (
            <Tool
              className="send"
              label={zh ? '发送' : 'Send'}
              disabled={(!draft.trim() && !file) || insufficient}
              onClick={submit}
            >
              <ArrowUp size={20} strokeWidth={2.5} />
            </Tool>
          )}
        </div>
        <p className="fine">
          {price('gen_ask', lang)}
          {zh ? ' / 次 · 重要结论请核对原文' : ' per question · Check important facts'}
        </p>
      </footer>
      {fileQuestion && exercise === pending && (
        <FilePractice
          file={{ id: pending.artifactId, course_id: course.id, file_name: pending.name }}
          close={() => practise(undefined)}
          done={() => {
            practise(undefined)
            hide()
          }}
        />
      )}
      {!!preview && (
        <Dialog title={zh ? '查看图片' : 'View image'} width={980} onClose={() => view('')}>
          <img className="image-full" src={preview} alt={zh ? '图片' : 'Image'} />
        </Dialog>
      )}
      {confirm && (
        <Confirm
          danger
          title={zh ? '清空当前课程的对话？' : 'Clear this conversation?'}
          detail={zh ? '仅移除这门课在本机的问答记录。' : 'Remove this course’s messages on this device.'}
          label={zh ? '清空' : 'Clear'}
          onClose={() => show(false)}
          onConfirm={() => {
            session.clear()
            show(false)
          }}
        />
      )}
    </ToolWindow>
  )
}

export default function Assistant() {
  const { user } = useAuth()
  const { guest, mine, loading } = useWorkspace()
  const { ask } = useDock()
  const zh = useLang().lang === 'zh'
  const course = mine.find((c) => c.id === ask.courseId) ?? mine[0]
  const composer = useComposers(course?.id, ask.prefill, ask.clearPrefill)
  if (loading || !user) return null
  if (!course || guest)
    return ask.visible ? (
      <ToolWindow
        kind="ask"
        title={zh ? 'AI 问答' : 'AI Q&A'}
        icon={<Sparkles size={18} />}
        close={ask.hideAsk}
      >
        <div className="window-scroll">
          <Blank
            icon={Sparkles}
            title={
              guest
                ? zh
                  ? '注册后可以提问'
                  : 'Sign up to ask questions'
                : zh
                  ? '先加入一门课程'
                  : 'Join a course first'
            }
          >
            <Link href={guest ? '/register' : '/dashboard'} className="btn primary" onClick={ask.hideAsk}>
              {guest ? (zh ? '注册账号' : 'Sign up') : zh ? '选择课程' : 'Choose a course'}
            </Link>
          </Blank>
        </div>
      </ToolWindow>
    ) : null
  return <Conversation key={user.id + ':' + course.id} userId={user.id} course={course} composer={composer} />
}
