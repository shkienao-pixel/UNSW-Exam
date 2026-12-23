import { describe, it, expect } from 'vitest'
import { guideOf, asContent } from '@/features/knowledge/document'
import {
  applyProgress,
  completion,
  flattenTree,
  outlineOf,
  statusUpdate,
  scheduleInput,
} from '@/features/knowledge/outlineModel'

describe('published guides', () => {
  it('decodes JSON envelopes and avoids dropping plain weekly text', () => {
    const data = asContent({
      format: 'json',
      content: JSON.stringify({
        weeks: [{ week: 3, title: 'Edges', key_points: ['Detection'], content: 'Signals' }],
      }),
    })
    const guide = guideOf(data.value, 'en')
    expect(guide.chapters[0]).toMatchObject({
      label: 'W3',
      title: 'Edges',
      content: 'Signals',
      sections: [{ points: ['Detection'] }],
    })
  })
  it('prefers localized text, falling back to the other language', () => {
    const raw = {
      weeks: [
        {
          week: 2,
          week_overview: { title_zh: '颜色', title_en: 'Color' },
          knowledge_modules: [{ title_zh: '通道', key_points_zh: ['RGB'] }],
          revision_focus: { common_mistakes_en: ['Channels'] },
        },
      ],
    }
    expect(guideOf(raw, 'en').chapters[0]).toMatchObject({
      title: 'Color',
      sections: [{ title: '通道', points: ['RGB'] }],
      avoid: ['Channels'],
    })
  })
  it('tolerates sparse documents', () => {
    expect(guideOf(null, 'zh').chapters).toEqual([])
    expect(guideOf({ sections: [null] }, 'zh').chapters[0].terms).toEqual([])
    expect(asContent({ format: 'json', content: 'not JSON' }).format).toBe('markdown')
  })
})
describe('outline identity and progress', () => {
  const roots = outlineOf({
    format: 'markdown',
    content: '## **Week One**\n- Color\n  - RGB\n  - Gray\n## Week Two',
  })
  const list = flattenTree(roots)
  it('keeps previous slugs and week ids', () => {
    expect(list.map((n) => n.id)).toEqual(['week_one_0', 'color_1', 'rgb_2', 'gray_3', 'week_two_4'])
    const week = outlineOf({ weeks: [{ week: 3, nodes: [{ id: 'known', title: 'Topic' }] }] })[0]
    expect(week.id).toBe('week_3')
    expect(week.children[0].id).toBe('known')
  })
  it('includes completed ancestors but no unrelated topics', () => {
    const progress = applyProgress('c', [], [{ node_id: 'rgb_2', done: true, priority: 'high' }])
    const updates = completion(list, new Map(progress.map((v) => [v.node_id, v])), list[3], true, false)
    expect(updates.map((u) => u.node_id)).toEqual(['gray_3', 'color_1', 'week_one_0'])
    expect(completion(list, new Map(), roots[0], true, true)).toHaveLength(4)
    expect(applyProgress('c', progress, updates)[0].priority).toBe('high')
  })
  it('retains 1/3/7 day review intervals', () => {
    expect(statusUpdate('a', 'learned', 0).next_review_at).toBe('1970-01-04T00:00:00.000Z')
    expect(statusUpdate('a', 'mastered', 0)).toMatchObject({
      done: true,
      next_review_at: '1970-01-08T00:00:00.000Z',
    })
    expect(statusUpdate('a', 'review_due', 0).next_review_at).toBe('1970-01-02T00:00:00.000Z')
  })
})

it('keeps original topic keys and schedule payload when bilingual labels are present', () => {
  const node = { title: '图像配准', title_zh: '图像配准', title_en: 'Image registration' }
  const weeks = [{ week: 4, title: '几何', title_en: 'Geometry', title_zh: '几何', nodes: [node] }]
  const current = flattenTree(outlineOf({ weeks }))
  const previous = flattenTree(
    outlineOf({ weeks: [{ week: 4, title: '几何', nodes: [{ title: '图像配准' }] }] }),
  )
  expect(current[0].translations?.en).toBe('Week 4 · Geometry')
  expect(current[1].translations?.en).toBe('Image registration')
  expect(scheduleInput(current, new Map())).toEqual(scheduleInput(previous, new Map()))
})
