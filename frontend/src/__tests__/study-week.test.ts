import { describe, it, expect } from 'vitest'
import { teachingWeek } from '@/lib/studyWeek'
import { taskDestination } from '@/features/planner/plan'
import { searchCollection } from '@/features/resources/search'
import type { Artifact, Course } from '@/lib/types'
import { returnRoute } from '@/lib/return-route'

describe('find the same teaching week from library, plan and course materials', () => {
  const course = { id: 'cv', code: 'COMP9517', name: 'Computer Vision' } as Course
  const files = [1, 2, 10, 11, null].map((week, i) => ({
    id: i,
    week,
    course_id: 'cv',
    file_type: 'pdf',
    file_name: week ? 'Lecture ' + week + ' Intro.pdf' : 'Week-01 Extra Notes.pdf',
    doc_type: 'lecture',
  })) as Artifact[]
  const find = (query: string, week = 0) =>
    searchCollection(files, course, { query, week, category: 'all', access: 'all' }).map((f) => f.id)
  it.each([
    'COMP 9517 Week 1',
    'comp9517 w1',
    'COMP9517 wk01',
    '第一周',
    '第 １ 周',
    'Week-01',
    '第1週',
    'W1 lecture',
  ])('matches %s without using course digits or weeks 10 and 11', (term) => {
    expect(find(term)).toEqual([0, 4])
  })
  it('respects explicit filters and leaves non-week file names alone', () => {
    expect(find('Week 1', 2)).toEqual([])
    expect(find('Week 1 Intro')).toEqual([0])
    expect(find('第十一周')).toEqual([3])
    expect(find('', 1)).toEqual([0, 4])
    expect(teachingWeek('Review 2026').week).toBe(0)
    expect(teachingWeek('Week 1 Week 2').week).toBe(0)
    expect(returnRoute('/courses/cv?view=resources&week=2&token=unsafe')).toBe(
      '/courses/cv?view=resources&week=2',
    )
    expect(returnRoute('/courses/cv?view=resources&from=library&week=2')).toBe(
      '/courses/cv?view=resources&from=library&week=2',
    )
    expect(returnRoute('/courses/cv?view=quiz&mode=practice&from=resources&week=2')).toBe(
      '/courses/cv?view=quiz&mode=practice&from=resources&week=2',
    )
    expect(returnRoute('/courses/cv?view=quiz&mode=practice&from=//bad.test&week=2')).toBe(
      '/courses/cv?view=quiz&mode=practice',
    )
    expect(returnRoute('/courses/cv?view=resources&week=-1')).toBe('/courses/cv?view=resources')
  })
  it('opens the right list without starting a purchase or using task ids as file ids', () => {
    expect(taskDestination('cv', 'kp', 'Edges', 'Week 2', true).href).toBe(
      '/courses/cv?view=resources&from=planner&week=2',
    )
    expect(taskDestination('cv', 'paper', '模拟考试', undefined, false).href).toBe(
      '/courses/cv?view=quiz&mode=mock',
    )
    expect(taskDestination('cv', 'paper', '2023 Final', undefined, false).href).toBe('/courses/cv?view=quiz')
    expect(taskDestination('cv', 'kp', '错题回顾', '', true).href).toBe('/courses/cv?view=notes-and-mistakes')
  })
})
