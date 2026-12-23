import { authenticated, backend, BadRequest, forward, readObject } from '@/server/backend'

export const POST = authenticated(async (request, bearer) => {
  const { question, answer } = await readObject(request)
  if (typeof question !== 'string' || !question.trim() || typeof answer !== 'string' || !answer.trim())
    throw new BadRequest('Question and answer required')
  return forward(backend('/generate/explain-with-image'), request, bearer, { question, answer })
})
