// Temporary user-selected raster samples live only in this preview process.
import { randomUUID } from 'node:crypto'
import { fail } from './state.mjs'

function isRaster(type, data) {
  switch (type) {
    case 'image/png':
      return data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    case 'image/jpeg':
      return data.subarray(0, 3).toString('hex') === 'ffd8ff'
    case 'image/webp':
      return data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP'
    case 'image/gif':
      return ['GIF87a', 'GIF89a'].includes(data.toString('ascii', 0, 6))
    default:
      return false
  }
}

export async function shareImage(db, body) {
  const type = body.image?.type || body.mime_type
  const bytes =
    body.image instanceof Blob
      ? Buffer.from(await body.image.arrayBuffer())
      : Buffer.from(typeof body.data === 'string' ? body.data : '', 'base64')
  if (bytes.length > 10 * 1024 ** 2) fail(413, '图片超过 10 MB。')
  if (!isRaster(type, bytes)) fail(422, '请选择 PNG、JPEG、GIF 或 WebP 示例图片。')
  let used = bytes.length
  for (const item of db.images.values()) used += item.bytes.length
  if (used > 48 * 1024 ** 2) fail(413, '本机样例图片空间已满，请还原样例后再试。')
  const path = '/__preview/image/' + randomUUID()
  db.images.set(path, { type, bytes })
  return { url: db.origin + path }
}

export function openImage(db, path) {
  const file = db.images.get(path)
  if (!file) fail(404, '示例已重置。')
  return new Response(file.bytes, {
    headers: {
      'Content-Type': file.type,
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
