// Rasterise our vector at native resolution. Installed apps get a full-bleed background.
import sharp from 'sharp'
import { readFile, writeFile } from 'node:fs/promises'
const dir = new URL('../public/', import.meta.url)
const mark = await readFile(new URL('mark.svg', dir))
const background = '#f9fbff'

for (const size of [180, 192, 512]) {
  const side = Math.round(size * 0.78)
  const image = await sharp(mark, { density: 720 }).resize(side, side).png().toBuffer()
  const png = await sharp({ create: { width: size, height: size, channels: 3, background } })
    .composite([{ input: image, gravity: 'centre' }])
    .removeAlpha()
    .png()
    .toBuffer()
  const path = size === 180 ? 'apple-touch-icon.png' : `icons/icon-${size}x${size}.png`
  await writeFile(new URL(path, dir), png)
}

// Keep the mark legible even when the browser colours the active tab blue.
const tile = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
    <rect width="256" height="256" rx="60" fill="${background}"/>
  </svg>`,
)
const foreground = await sharp(mark, { density: 720 }).resize(224, 224).png().toBuffer()
const tab = await sharp(tile)
  .composite([{ input: foreground, gravity: 'centre' }])
  .png()
  .toBuffer()
const sizes = [16, 32, 48]
const frames = await Promise.all(sizes.map((size) => sharp(tab).resize(size).png().toBuffer()))
await writeFile(new URL('icons/exam-master-32.png', dir), frames[sizes.indexOf(32)])

// ICO header and one 16-byte directory entry per embedded RGBA PNG.
const header = Buffer.alloc(6 + 16 * frames.length)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(frames.length, 4)
let offset = header.length
for (const [index, frame] of frames.entries()) {
  const entry = 6 + 16 * index
  header[entry] = header[entry + 1] = sizes[index]
  header.writeUInt16LE(1, entry + 4)
  header.writeUInt16LE(32, entry + 6)
  header.writeUInt32LE(frame.length, entry + 8)
  header.writeUInt32LE(offset, entry + 12)
  offset += frame.length
}
await writeFile(new URL('favicon.ico', dir), Buffer.concat([header, ...frames]))
await writeFile(new URL('../../docs/preview/mark.svg', import.meta.url), mark)
