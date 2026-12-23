// Local-only review server. This entry point is outside the Next.js route tree.
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { build, dir } from './build.mjs'
import { materialPage } from './material.mjs'
import { createDemo } from './data.mjs'
import { fail } from './state.mjs'
import { openImage } from './images.mjs'
import { handle } from './api.mjs'

const inspection = process.argv.includes('--inspection')
const hostname = '127.0.0.1',
  port = inspection ? 3213 : 3212
const origin = 'http://' + hostname + ':' + port
const startPath = '/__preview/'
const url = origin + startPath
const entry = readFileSync(new URL('./index.html', import.meta.url))
let db = createDemo(origin)
const page = (content) => new Response(content, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })

async function readBody(req) {
  if (['GET', 'HEAD'].includes(req.method)) return {}
  let n = 0
  const chunks = []
  for await (const chunk of req) {
    n += chunk.length
    if (n > 14 * 1024 * 1024) fail(413, '预览只接受 14 MB 以内的示例请求。')
    chunks.push(chunk)
  }
  if (!n) return {}
  const body = Buffer.concat(chunks)
  const type = req.headers['content-type'] || ''
  if (type.startsWith('multipart/form-data')) {
    const fields = await new Response(body, { headers: { 'Content-Type': type } }).formData()
    return Object.fromEntries(fields.entries())
  }
  try {
    return JSON.parse(body.toString())
  } catch {
    fail(400, '无法读取示例。')
  }
}
async function fixture(req, pathname, searchParams) {
  if (pathname === startPath || pathname === '/__preview') return page(entry)
  if (pathname === startPath + 'status') return Response.json({ service: 'ExamMaster-local-only' })
  if (pathname === startPath + 'reset' && req.method === 'POST') {
    db = createDemo(origin)
    return Response.json({ ok: true })
  }
  if (pathname.startsWith(startPath + 'image/')) return openImage(db, pathname)
  if (pathname.startsWith(startPath + 'material/')) {
    const [, , , courseId, fileId] = pathname.split('/')
    const course = db.all.find((c) => c.info.id === courseId)
    const file = course?.files.find((f) => String(f.id) === fileId || (!fileId && f.doc_type === 'lecture'))
    if (!file || file.is_locked) fail(404, '没有这项可用的样例。')
    if (courseId === 'vision' && file.id === 2 && file.file_hash === 'sample-vision1') {
      return new Response(readFileSync(new URL('./fixtures/sobel-lab.pdf', import.meta.url)), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'inline; filename="sobel-lab.pdf"',
        },
      })
    }
    return page(materialPage(course, file))
  }
  if (pathname.startsWith(startPath)) fail(404, '预览资源不存在。')
  const path = pathname.replace(/^\/(?:gateway\/)?/, '')
  const result = await handle(db, {
    path,
    parts: path.split('/'),
    query: Object.fromEntries(searchParams),
    method: req.method,
    body: await readBody(req),
    adminKey: req.headers['x-admin-secret'],
    token: req.headers.authorization,
    key: req.headers['idempotency-key'],
  })
  if (result === undefined) fail(404, '当前样例中没有此记录。')
  return result instanceof Response ? result : Response.json(result)
}
async function send(res, data) {
  res.writeHead(data.status, { 'Cache-Control': 'no-store', ...Object.fromEntries(data.headers) })
  if (data.body) await pipeline(Readable.fromWeb(data.body), res)
  else res.end()
}

async function launch() {
  build(inspection)
  const { default: next } = await import('next')
  const app = next({ dev: false, dir, hostname, port })
  await app.prepare()
  const render = app.getRequestHandler()
  const server = createServer(async (req, res) => {
    try {
      if ('http://' + req.headers.host !== origin || (req.headers.origin && req.headers.origin !== origin))
        fail(403, '仅限本机预览。')
      if (!req.url.startsWith('/') || req.url.startsWith('//')) fail(400, '无效路径。')
      const { pathname, searchParams, origin: requested } = new URL(req.url, origin)
      if (requested !== origin) fail(400, '无效地址。')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; base-uri 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' blob: data:; font-src 'self' data:; media-src 'self' blob: data:; frame-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'self'; form-action 'self'",
      )
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      if (/^\/(gateway|api|__preview)(\/|$)/.test(pathname))
        return await send(res, await fixture(req, pathname, searchParams))
      if (
        !['GET', 'HEAD'].includes(req.method) ||
        pathname.startsWith('/_next/image') ||
        /%(2f|5c)/i.test(pathname)
      )
        fail(403, '仅允许在预览中打开页面。')
      await render(req, res)
    } catch (error) {
      if (res.destroyed || res.headersSent) return res.end()
      if (!(error instanceof Response)) console.error('Local preview request error:', error.name)
      await send(
        res,
        error instanceof Response
          ? error
          : Response.json({ detail: '预览暂时不可用，请还原样例。' }, { status: 500 }),
      ).catch(() => res.destroy())
    }
  })
  server.listen(port, hostname, () => {
    if (process.send) process.send({ ready: origin })
    console.info('Exam Master · 本地预览 ' + url)
    if (process.argv.includes('--open') && process.platform === 'darwin')
      spawn('open', [url], { stdio: 'ignore' }).unref()
  })
}
if (inspection && process.send) process.once('disconnect', () => process.exit(0))
await launch()
