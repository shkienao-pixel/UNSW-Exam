import { copyFileSync, cpSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Keep the worker, Asian character maps and font fallbacks on our origin and
// versioned with the lazy client. This runs at build time, never on a request.
export function preparePdfAssets() {
  // The only public handout is our own illustrated lab. Never copy uploads or a whole directory.
  copyFileSync(
    join(process.cwd(), 'preview/fixtures/sobel-lab.pdf'),
    join(process.cwd(), 'public/sobel-lab.pdf'),
  )
  const source = join(process.cwd(), 'node_modules', 'pdfjs-dist')
  const { version } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
  const dest = join(process.cwd(), 'public', 'pdfjs', version)
  mkdirSync(dest, { recursive: true })
  for (const family of ['cmaps', 'standard_fonts', 'iccs', 'wasm']) {
    cpSync(join(source, family), join(dest, family), { recursive: true })
  }
  copyFileSync(join(source, 'legacy/build/pdf.worker.min.mjs'), join(dest, 'pdf.worker.min.mjs'))
  copyFileSync(join(source, 'LICENSE'), join(dest, 'LICENSE'))
}
