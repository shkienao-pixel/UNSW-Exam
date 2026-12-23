import { BookMarked, BookOpen, CalendarDays, Files, Layers3, MonitorPlay, PencilRuler } from 'lucide-react'

export const FEATURES = [
  { view: 'resources', labelKey: 'files', icon: Files },
  { view: 'flashcards', labelKey: 'flashcards', icon: Layers3 },
  { view: 'quiz', labelKey: 'quiz', icon: PencilRuler },
  { view: 'notes-and-mistakes', labelKey: 'mistakes', icon: BookMarked },
  { view: 'planner', labelKey: 'planner', icon: CalendarDays },
  { view: 'course-summary', labelKey: 'knowledge_summary', icon: BookOpen },
  { view: 'classroom', labelKey: 'classroom', icon: MonitorPlay },
] as const

export type FeatureView = (typeof FEATURES)[number]['view']
export const courseUrl = (courseId: string, view: FeatureView = 'flashcards') =>
  '/courses/' + encodeURIComponent(courseId) + '?view=' + view

export function courseView(view: string | null): FeatureView {
  if (view === 'mistakes') return 'notes-and-mistakes'
  if (view === 'exam') return 'quiz'
  if (view === 'summary' || view === 'outline') return 'course-summary'
  if (view === 'files') return 'resources'
  return FEATURES.find((feature) => feature.view === view)?.view ?? 'flashcards'
}
