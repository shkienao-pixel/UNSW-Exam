'use client'
import { courseMatches, courseNames } from '@/lib/course-names'
import { CourseTitle } from '@/components/CourseTitle'
import { useState } from 'react'
import { BookOpen, CalendarDays, Plus, Trash2 } from 'lucide-react'
import { Button, Tool, Blank, Notice } from '@/design/ui'
import { errorMessage } from '@/lib/http/client'
import { DateTimeField } from '@/design/DateTimeField'
import { formatDate, idPart, type Course } from './api'
import { useAdmin, Find, Action, Refresh } from './shared'

type Target = { kind: 'create' } | { kind: 'delete' | 'date'; course: Course }
function Edit({ target, close }: { target: Target; close: () => void }) {
  const { zh, client, setCourses, courses, message } = useAdmin()
  const [code, setCode] = useState('')
  const [english, setEnglish] = useState('')
  const [chinese, setChinese] = useState('')
  function changeCode(codeValue: string) {
    const nextCode = codeValue.toUpperCase()
    const prior = courseNames({ code, name: '' })
    const next = courseNames({ code: nextCode, name: '' })
    if (!english || english === prior.en) setEnglish(next.en)
    if (!chinese || chinese === prior.zh) setChinese(next.zh)
    setCode(nextCode)
  }
  const validPair =
    /[a-z]/i.test(english) && !/[\u3400-\u9fff]/u.test(english) && /[\u3400-\u9fff]/u.test(chinese)
  const composed = english.trim() + ' · ' + chinese.trim()
  const [exam, setDate] = useState(() => (target.kind === 'create' ? '' : (target.course.exam_date ?? '')))
  async function submit() {
    const exam_date = exam ? new Date(exam).toISOString() : null
    if (target.kind === 'create') {
      const created = await client.post<Course>('/admin/courses', {
        code: code.trim(),
        name: composed,
        ...(exam_date ? { exam_date } : {}),
      })
      if (!created.id) throw new Error(zh ? '未收到课程编号' : 'Course ID missing')
      setCourses([...courses, created])
      message(zh ? '已创建课程 ' + created.code : 'Created ' + created.code)
    } else if (target.kind === 'date') {
      const updated = await client.examDate(target.course.id, exam_date)
      if (!updated.id) throw new Error(zh ? '无法确认考试时间' : 'Exam date was not confirmed')
      setCourses(courses.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)))
      message(zh ? '已更新考试时间' : 'Exam date updated')
    } else {
      await client.remove('/admin/courses/' + idPart(target.course.id))
      setCourses(courses.filter((c) => c.id !== target.course.id))
      message(zh ? '课程已删除' : 'Course deleted')
    }
  }
  if (target.kind === 'delete')
    return (
      <Action
        danger
        title={(zh ? '删除课程 ' : 'Delete course ') + target.course.code + '?'}
        label={zh ? '删除课程' : 'Delete course'}
        onClose={close}
        commit={submit}
      >
        <p>
          <CourseTitle course={target.course} />
        </p>
        <Notice tone="warning">
          {zh
            ? '课程及关联数据将被移除，此操作无法撤销。'
            : 'The course and its associated data will be removed permanently.'}
        </Notice>
      </Action>
    )
  const creating = target.kind === 'create'
  return (
    <Action
      title={creating ? (zh ? '新建课程' : 'New course') : zh ? '考试时间' : 'Exam date'}
      label={creating ? (zh ? '创建' : 'Create') : zh ? '保存' : 'Save'}
      onClose={close}
      commit={submit}
      disabled={creating && (!code.trim() || !validPair || composed.length > 120)}
    >
      {creating ? (
        <>
          <label className="field">
            {zh ? '课程代码' : 'Course code'}
            <input
              required
              className="control"
              value={code}
              onChange={(e) => changeCode(e.target.value)}
              placeholder="COMP9517"
            />
          </label>
          <label className="field">
            {zh ? '英文名' : 'English title'}
            <input
              required
              className="control"
              lang="en"
              value={english}
              onChange={(e) => setEnglish(e.target.value)}
              placeholder="Computer Vision"
            />
          </label>
          <label className="field">
            {zh ? '课程名称 · 中文名' : 'Chinese title'}
            <input
              required
              className="control"
              lang="zh"
              value={chinese}
              onChange={(e) => setChinese(e.target.value)}
              placeholder="计算机视觉"
            />
          </label>
          {!!(chinese.trim() || english.trim()) &&
            (validPair && composed.length <= 120 ? (
              <p className="fine" aria-live="polite">
                {composed}
              </p>
            ) : (
              <p className="fine">
                {zh
                  ? '请填写中英文课名，总长度不超过 120 个字符。'
                  : 'Include both titles in 120 characters or fewer.'}
              </p>
            ))}
        </>
      ) : (
        <p>
          {target.course.code} · <CourseTitle course={target.course} />
        </p>
      )}
      <DateTimeField label={zh ? '考试时间' : 'Exam time'} value={exam} onChange={setDate} />
      {!creating && (
        <p className="fine">
          {zh
            ? '保存后学生端的倒计时和复习计划会随之更新。'
            : 'This date sets the countdown and daily study schedule.'}
        </p>
      )}
    </Action>
  )
}

export default function Courses() {
  const { courses, setCourses, lang, zh, client } = useAdmin()
  const [query, setQuery] = useState('')
  const [target, open] = useState<Target | null>(null)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const filtered = courses.filter((c) => courseMatches(c, query))
  async function load() {
    wait(true)
    report('')
    try {
      setCourses(await client.courses())
    } catch (e) {
      report(errorMessage(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="stack">
      <div className="admin-toolbar">
        <Find value={query} set={setQuery} label={zh ? '搜索课程' : 'Search courses'} />
        <div className="cluster">
          <Refresh run={load} busy={busy} />
          <Button className="primary" onClick={() => open({ kind: 'create' })} disabled={busy}>
            <Plus size={16} />
            {zh ? '新建课程' : 'New course'}
          </Button>
        </div>
      </div>
      <Notice>{error}</Notice>
      {filtered.length ? (
        <ul className="panel admin-panel">
          {filtered.map((c) => (
            <li className="admin-row" key={c.id}>
              <span className="admin-icon">
                <BookOpen size={19} />
              </span>
              <div className="admin-info">
                <strong>
                  {c.code}{' '}
                  <span className="muted">
                    <CourseTitle course={c} />
                  </span>
                </strong>
                <p className="fine">
                  {zh ? '创建于 ' : 'Created '}
                  {formatDate(c.created_at, lang, true)}
                </p>
              </div>
              <div className="admin-actions">
                <Button className="small" disabled={busy} onClick={() => open({ kind: 'date', course: c })}>
                  <CalendarDays size={15} />
                  {c.exam_date ? formatDate(c.exam_date, lang) : zh ? '设置考试时间' : 'Set exam date'}
                </Button>
                <Tool
                  className="danger"
                  label={(zh ? '删除课程 ' : 'Delete course ') + c.code}
                  disabled={busy}
                  onClick={() => open({ kind: 'delete', course: c })}
                >
                  <Trash2 size={16} />
                </Tool>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Blank icon={BookOpen} title={zh ? '没有匹配的课程' : 'No courses found'} />
      )}
      {target && <Edit target={target} close={() => open(null)} />}
    </div>
  )
}
