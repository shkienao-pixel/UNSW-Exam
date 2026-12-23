import { attachment } from '../attachments'
import { req } from './client'

export async function imageLink(value: string, questionId?: number, force = false) {
  const media = attachment(value)
  if (!media || (media.temporary && !force)) return value
  const query = questionId ? '?question_id=' + questionId : ''
  const result = await req<{ url: string }>('/media/' + media.path + '/link' + query)
  const issued = attachment(result.url)
  if (!issued?.temporary || issued.path !== media.path) throw new Error('Invalid attachment link')
  return result.url
}
