import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { preparePdfAssets } from '../scripts/pdf-assets.mjs'

export const dir = fileURLToPath(new URL('../', import.meta.url))
export function build(inspection = false) {
  const name = inspection ? 'inspection' : 'preview'
  const output = '.next-' + name
  process.chdir(dir)
  Object.assign(process.env, {
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    EXAM_LOCAL_PREVIEW: '1',
    EXAM_INSPECTION: inspection ? '1' : '',
    EXAM_LIGHT_DEV: '1',
    RAYON_NUM_THREADS: '2',
    EXAM_DEV_PROXY: '',
    NEXT_PUBLIC_API_URL: '/gateway',
    BACKEND_URL: 'http://127.0.0.1:1',
  })
  // Keep the standard dev / production build untouched. No staging or cloud .env is needed.
  preparePdfAssets()
  const hash = createHash('sha256')
  const visit = (path) => {
    for (const file of readdirSync(path, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const filePath = join(path, file.name)
      if (file.isDirectory()) visit(filePath)
      else if (file.isFile()) hash.update(filePath).update(readFileSync(filePath))
    }
  }
  for (const path of ['src', 'public']) visit(path)
  for (const file of [
    'next.config.ts',
    'tsconfig.json',
    'package.json',
    'pnpm-lock.yaml',
    'postcss.config.mjs',
    'preview/build.mjs',
    'scripts/pdf-assets.mjs',
  ])
    hash.update(readFileSync(file))
  const fingerprint = hash.update(process.version).digest('hex')
  const cache = join(output, 'source.sha256')
  if (
    existsSync(join(output, 'BUILD_ID')) &&
    existsSync(cache) &&
    readFileSync(cache, 'utf8') === fingerprint
  )
    return
  writeFileSync(
    'tsconfig.' + name + '.json',
    JSON.stringify(
      {
        extends: './tsconfig.json',
        include: [
          'next-env.d.ts',
          'src/**/*.ts',
          'src/**/*.tsx',
          output + '/types/**/*.ts',
          output + '/dev/types/**/*.ts',
        ],
      },
      null,
      2,
    ),
  )
  const cli = 'node_modules/next/dist/bin/next'
  if (!existsSync(cli)) throw new Error('请先在 frontend 运行 pnpm install --frozen-lockfile。')
  const result = spawnSync(process.execPath, [cli, 'build'], { stdio: 'inherit', env: process.env })
  if (result.status !== 0) process.exit(result.status || 1)
  writeFileSync(cache, fingerprint)
}
