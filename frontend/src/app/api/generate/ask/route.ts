/** Compatibility for clients that still call the original Next endpoint. */
import { authenticated, backend, BadRequest, bounded, forward, readObject } from '@/server/backend'

export const POST = authenticated(async (request, bearer) => {
  const multipart = request.headers.get('content-type')?.toLowerCase().includes('multipart/form-data')
  const form = multipart
    ? await (await bounded(request, 10 * 1024 * 1024 + 65536)).formData().catch(() => {
        throw new BadRequest()
      })
    : null
  const fields: Record<string, unknown> = form ? Object.fromEntries(form) : await readObject(request)
  const id = fields.course_id
  const text = form ? fields.query_text : fields.question
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(id)) throw new BadRequest('Invalid course')
  if (typeof text !== 'string' || !text.trim()) throw new BadRequest('Question required')
  const prefix = '/courses/' + id + '/generate/'
  const raw = fields.scope_set_id
  const scope = raw == null || raw === '' ? undefined : Number(raw)
  if (scope !== undefined && (!Number.isSafeInteger(scope) || scope < 1))
    throw new BadRequest('Invalid scope')
  const requireContext = fields.require_context === true || fields.require_context === 'true'
  const image = form?.get('image_file')
  if (image != null) {
    if (typeof image === 'string' || !image.size) throw new BadRequest('Invalid image')
    if (image.size > 10 * 1024 * 1024) throw new BadRequest('Image too large', 413)
    const input = new FormData()
    input.set('query_text', text.trim())
    input.set('image_file', image)
    if (scope != null) input.set('scope_set_id', String(scope))
    if (typeof fields.context_mode === 'string') input.set('context_mode', fields.context_mode)
    if (requireContext) input.set('require_context', 'true')
    return forward(backend(prefix + 'ask-image'), request, bearer, input)
  }
  return forward(backend(prefix + 'ask'), request, bearer, {
    question: text.trim(),
    scope_set_id: scope,
    context_mode: fields.context_mode ?? 'all',
    ...(requireContext ? { require_context: true } : {}),
  })
})
