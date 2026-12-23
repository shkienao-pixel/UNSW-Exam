import AuthForm from '@/features/auth/AuthForm'

export const metadata = { title: '找回密码' }
export default function Page() {
  return <AuthForm mode="forgot" />
}
