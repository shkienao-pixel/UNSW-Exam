import type { NextConfig } from 'next'
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from 'next/constants'
import { preparePdfAssets } from './scripts/pdf-assets.mjs'

const securityHeaders = [
  // 防止点击劫持
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  // 防止 MIME 嗅探
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // 限制 Referer 信息泄露
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // 防止跨域信息泄露（仅同源读取 opener）
  { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
]

const previewName = process.env.EXAM_INSPECTION === '1' ? 'inspection' : 'preview'

const nextConfig: NextConfig = {
  devIndicators: false,
  ...(process.env.EXAM_LOCAL_PREVIEW === '1'
    ? { distDir: '.next-' + previewName, typescript: { tsconfigPath: 'tsconfig.' + previewName + '.json' } }
    : {}),
  ...(process.env.EXAM_LIGHT_DEV === '1'
    ? { experimental: { turbopackFileSystemCacheForDev: false, cpus: 1 } }
    : {}),
  async redirects() {
    return [{ source: '/intro-anim.html', destination: '/home', permanent: false }]
  },
  async rewrites() {
    const backend = process.env.EXAM_DEV_PROXY
    return backend ? [{ source: '/gateway/:path*', destination: backend + '/:path*' }] : []
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ]
  },
  // Include classroom prompt .md files in Vercel deployment
  outputFileTracingIncludes: {
    '/api/classroom/**': ['./src/lib/classroom/generation/prompts/**'],
  },
}

export default function config(phase: string) {
  if (phase === PHASE_PRODUCTION_BUILD || phase === PHASE_DEVELOPMENT_SERVER) preparePdfAssets()
  return nextConfig
}
