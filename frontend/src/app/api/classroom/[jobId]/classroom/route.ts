import { authenticated } from '@/server/backend'
import { inspectStudio } from '@/server/studio'

export async function GET(req: Request, ctx: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await ctx.params
  return authenticated((_, bearer) => inspectStudio(bearer, jobId, true))(req)
}
