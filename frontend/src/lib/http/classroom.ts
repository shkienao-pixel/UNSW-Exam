import { req } from './client'

export type SlideBlock =
  | { kind: 'image' | 'text' | 'math'; value: string }
  | { kind: 'table'; rows: string[][] }
export interface Slide {
  blocks?: SlideBlock[]
  heading: string
  subheading?: string
  bullets?: string[]
  explanation?: string
}
export interface LessonQuestion {
  id: string
  type: string
  question: string
  options?: { label: string; value: string }[]
  answer?: string[]
  analysis?: string
}
export type Scene = { id: string; title: string; order: number; narration?: string } & (
  | { type: 'slide'; content: Slide }
  | { type: 'quiz'; content: { questions: LessonQuestion[] } }
  | { type: 'interactive'; content: { url?: string; html?: string } }
)
export interface Lesson {
  id: string
  title: string
  scenes: Scene[]
}
export interface PastLesson {
  id: string
  title: string
  created_at: string
  artifact_ids?: number[]
}
export const classroom = {
  list: (courseId: string) => req<PastLesson[]>('/classroom/list/' + encodeURIComponent(courseId)),
  get: (id: string) => req<Lesson>('/classroom/' + encodeURIComponent(id)),
}
