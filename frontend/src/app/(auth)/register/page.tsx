import AuthForm from '@/features/auth/AuthForm'

export const metadata = { title: '注册' }
export default function Page() {
  return <AuthForm mode="register" />
}
