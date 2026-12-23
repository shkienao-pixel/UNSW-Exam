import { after } from 'next/server'
import { authenticated, readObject } from '@/server/backend'
import { accepted, begin, parseStudioInput, runLesson } from '@/server/studio'

export const maxDuration = 300
export const POST = authenticated(async (request, bearer) => {
  const input = parseStudioInput(await readObject(request, 4 * 1024 * 1024))
  const receipt = await begin(bearer)
  after(() => runLesson(bearer, receipt, input))
  return accepted(receipt.id)
})
