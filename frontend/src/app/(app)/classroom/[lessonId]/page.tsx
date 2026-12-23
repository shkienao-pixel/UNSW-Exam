import StudioViewer from '@/features/classroom/StudioViewer'

export default async function StudioLessonPage({ params }: { params: Promise<{ lessonId: string }> }) {
  return <StudioViewer id={(await params).lessonId} />
}
