import Link from 'next/link'
import { LanguageButton } from '@/design/ui'
import ExamMasterLogo from '@/components/ExamMasterLogo'
import './auth.css'

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-frame">
      <header>
        <Link prefetch={false} href="/">
          <ExamMasterLogo />
        </Link>
        <LanguageButton />
      </header>
      <main>{children}</main>
    </div>
  )
}
