import { describe, it, expect } from 'vitest'
import { lectureBucket } from './materialsModel'
import { sourceText, parseDraft, template } from './publishingModel'
describe('admin classification', () => {
  it('prefers assigned week to filename, retains bilingual fallback', () => {
    expect(lectureBucket('review week 1.pdf', 4)).toBe('w4_6')
    expect(lectureBucket('Week_2 notes')).toBe('w1_3')
    expect(lectureBucket('第 7 周')).toBe('w7_9')
    expect(lectureBucket('2022-wk10')).toBe('review')
    expect(lectureBucket('recap_w3.pdf')).toBe('review')
    expect(lectureBucket('Week 0')).toBeNull()
  })
})
describe('publishing', () => {
  it('keeps source whitespace through the editor and preview', () => {
    const content = '# Heading  \n\n    code\n'
    const row = {
      status: 'published' as const,
      updated_at: null,
      content_json: { format: 'markdown', content },
    }
    expect(sourceText(row)).toBe(content)
    expect(parseDraft(content, 'outline', false).data).toEqual(row.content_json)
  })
  it('rejects malformed JSON and unusable plan items', () => {
    const plans = [
      '{}',
      '{',
      '{"papers":false}',
      '{"knowledge_points":[{}]}',
      '{"papers":[{"id":"a","title":"A"},{"id":"a","title":"B"}]}',
    ]
    for (const p of plans) expect(parseDraft(p, 'blueprint', true).error).toBeTruthy()
    expect(parseDraft(template, 'blueprint', false).data?.papers).toHaveLength(2)
    expect(parseDraft('{', 'summary', true).error).toBeTruthy()
    expect(parseDraft('{"format":"summary_v1"}', 'summary', false).error).toBeTruthy()
  })
  it('preserves native summary_v1 envelopes', () => {
    const json = { format: 'summary_v1', sections: [{ title: 'Chapter' }] }
    expect(parseDraft(JSON.stringify(json), 'summary', true).data).toEqual(json)
  })
})
