import { courseNames } from '@/lib/course-names'

export function CourseTitle({ course }: { course: { code: string; name: string } }) {
  const { en, zh } = courseNames(course)
  return (
    <span className="course-name">
      {en && <span lang="en">{en}</span>}
      {zh && <span lang="zh-CN">{zh}</span>}
    </span>
  )
}

export function CourseScope({ course }: { course: { code: string; name: string } }) {
  return (
    <span className="scoped-course">
      <strong>{course.code}</strong>
      <CourseTitle course={course} />
    </span>
  )
}
