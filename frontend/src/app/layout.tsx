import type { Metadata, Viewport } from 'next'
import { AuthProvider } from '@/lib/auth-context'
import { LangProvider } from '@/lib/i18n'
import './globals.css'

export const metadata: Metadata = {
  title: { default: 'Exam Master', template: '%s · Exam Master' },
  description: '用英文原题练习，核对英文范例与中文解析。Bilingual study tools for lectures and past exams.',
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/favicon.ico?v=em1', sizes: '16x16 32x32 48x48', type: 'image/x-icon' },
      { url: '/icons/exam-master-32.png', sizes: '32x32', type: 'image/png' },
    ],
    apple: { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
  },
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Exam Master' },
  formatDetection: { telephone: false },
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f5f5f7' },
    { media: '(prefers-color-scheme: dark)', color: '#101114' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <LangProvider>
          <AuthProvider>{children}</AuthProvider>
        </LangProvider>
      </body>
    </html>
  )
}
