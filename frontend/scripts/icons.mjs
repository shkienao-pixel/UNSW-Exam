// Rasterise our vector at native resolution. Installed apps get a full-bleed background.
import sharp from 'sharp'
import { readFile, writeFile } from 'node:fs/promises'
const dir = new URL('../public/', import.meta.url)
const mark = await readFile(new URL('mark.svg', dir))
for (const size of [192, 512]) {
  const side = Math.round(size * 0.78)
  const image = await sharp(mark, { density: 720 }).resize(side, side).png().toBuffer()
  const png = await sharp({ create: { width: size, height: size, channels: 3, background: '#f9fbff' } })
    .composite([{ input: image, gravity: 'centre' }])
    .removeAlpha()
    .png()
    .toBuffer()
  await writeFile(new URL('icons/icon-' + size + 'x' + size + '.png', dir), png)
}
await writeFile(new URL('../../docs/preview/mark.svg', import.meta.url), mark)
