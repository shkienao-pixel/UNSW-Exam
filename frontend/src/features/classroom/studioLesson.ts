import type { Stage, Scene as GeneratedScene } from '@/lib/classroom/types/stage'
import type { PPTElement } from '@/lib/classroom/types/slides'
import type { Lesson, Scene, SlideBlock } from '@/lib/http/classroom'
import { fileUrl } from '@/features/resources/files'

export interface StudioData {
  id: string
  stage: Stage
  scenes: GeneratedScene[]
}

/** The authoring engine positions objects on a fixed canvas. Reflow content for reading. */
function content(item: PPTElement): SlideBlock[] {
  switch (item.type) {
    case 'text':
      return item.content ? [{ kind: 'text', value: item.content }] : []
    case 'shape':
      return item.text?.content ? [{ kind: 'text', value: item.text.content }] : []
    case 'latex':
      return [{ kind: 'math', value: item.latex }]
    case 'image': {
      const src = fileUrl(item.src)
      return src ? [{ kind: 'image', value: src }] : []
    }
    case 'table':
      return [{ kind: 'table', rows: item.data.map((row) => row.map((cell) => cell.text)) }]
    case 'chart': {
      const { labels, legends, series } = item.data
      return [
        {
          kind: 'table',
          rows: [
            ['', ...labels],
            ...series.map((row, i) => [legends[i] ?? String(i + 1), ...row.map(String)]),
          ],
        },
      ]
    }
    default:
      return []
  }
}

function convert(scene: GeneratedScene): Scene {
  const speech = scene.actions?.flatMap((a) => (a.type === 'speech' ? [a.text] : [])).join('\n\n')
  const meta = { id: scene.id, title: scene.title, order: scene.order, narration: speech }
  const body = scene.content
  switch (body.type) {
    case 'interactive':
      return { ...meta, type: 'interactive', content: { url: body.url, html: body.html } }
    case 'quiz':
      return { ...meta, type: 'quiz', content: { questions: body.questions } }
    case 'pbl': {
      const { projectInfo, issueboard } = body.projectConfig
      return {
        ...meta,
        type: 'slide',
        content: {
          heading: projectInfo.title,
          subheading: projectInfo.description,
          bullets: issueboard.issues.map((task) =>
            [task.title, task.description].filter(Boolean).join(' — '),
          ),
        },
      }
    }
    case 'slide': {
      const ordered = [...(body.canvas.elements ?? [])].sort((a, b) => a.top - b.top || a.left - b.left)
      return { ...meta, type: 'slide', content: { heading: scene.title, blocks: ordered.flatMap(content) } }
    }
  }
}

export function studioLesson(data: StudioData, id: string): Lesson {
  if (
    data?.id !== id ||
    data.stage?.id !== id ||
    !data.scenes?.length ||
    data.scenes.some((scene) => scene.stageId !== id || scene.content?.type !== scene.type)
  )
    throw new Error('Incomplete classroom')
  return { id, title: data.stage.name, scenes: data.scenes.map(convert) }
}
