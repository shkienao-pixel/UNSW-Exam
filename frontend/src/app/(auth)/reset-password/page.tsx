import AuthForm from '@/features/auth/AuthForm'

export const metadata = { title: '重置密码' }
export default function Page() {
  return <AuthForm mode="reset" />
}
