import { authenticated, backend, BadRequest, forward, readObject } from '@/server/backend'

type Resource = 'settings' | 'progress' | 'today_plan'

export function reviewRoute(resource: Resource) {
  return authenticated(async (request, bearer) => {
    const url = backend('/review/' + resource)
    if (request.method === 'GET') {
      const course = new URL(request.url).searchParams.get('courseId')
      if (!course) throw new BadRequest('courseId required')
      url.searchParams.set('course_id', course)
      return forward(url, request, bearer)
    }
    return forward(url, request, bearer, await readObject(request))
  })
}
