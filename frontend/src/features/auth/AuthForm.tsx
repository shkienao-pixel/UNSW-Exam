'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CheckCircle2, Eye, EyeOff, KeyRound, MailCheck } from 'lucide-react'
import { returnRoute } from '@/lib/return-route'
import { useAuth } from '@/lib/auth-context'
import { useLang } from '@/lib/i18n'
import { auth } from '@/lib/http/account'
import { ApiError, errorMessage } from '@/lib/http/client'
import { Button, Notice, Tool } from '@/design/ui'

type Mode = 'login' | 'register' | 'forgot' | 'reset'
type Stage = Mode | 'verify' | 'sent' | 'changed'

function PasswordField({ repeat = false, current = false }: { repeat?: boolean; current?: boolean }) {
  const [visible, setVisible] = useState(false)
  const { lang } = useLang()
  const zh = lang === 'zh'
  return (
    <div className="field">
      <label htmlFor={repeat ? 'confirm' : 'password'}>
        {repeat ? (zh ? '确认密码' : 'Confirm password') : zh ? '密码' : 'Password'}
      </label>
      <div className="pass-field">
        <input
          name={repeat ? 'confirm' : 'password'}
          id={repeat ? 'confirm' : 'password'}
          type={visible ? 'text' : 'password'}
          required
          className="control"
          autoComplete={current ? 'current-password' : 'new-password'}
          minLength={current ? undefined : 8}
          placeholder={current || repeat ? undefined : zh ? '至少 8 位' : 'At least 8 characters'}
        />
        <Tool
          label={visible ? (zh ? '隐藏密码' : 'Hide password') : zh ? '显示密码' : 'Show password'}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </Tool>
      </div>
    </div>
  )
}

export default function AuthForm({ mode }: { mode: Mode }) {
  const [stage, setStage] = useState<Stage>(mode)
  const [email, setEmail] = useState('')
  const [activation, setActivation] = useState(false)
  const needInvite = stage === 'register' || (stage === 'login' && activation)
  const [invite, setInvite] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [sending, setSending] = useState(false)
  const [resent, setResent] = useState(false)
  const [error, setError] = useState('')
  const [recovery, setRecovery] = useState<string | null>(null)
  const otp = useRef<HTMLInputElement>(null)
  const { login, register, verify } = useAuth()
  const router = useRouter()
  const { lang } = useLang()
  const l = (zh: string, en: string) => (lang === 'zh' ? zh : en)
  const title = {
    login: activation ? l('完成注册', 'Finish signing up') : l('登录 Exam Master', 'Sign in'),
    register: l('创建账号', 'Create an account'),
    forgot: l('找回密码', 'Forgot password'),
    reset: l('设置新密码', 'Reset password'),
    verify: l('验证邮箱', 'Verify your email'),
    sent: l('重置链接已发送', 'Check your inbox'),
    changed: l('密码已更新', 'Password updated'),
  }[stage]
  const submitLabel = {
    login: activation ? l('激活并登录', 'Activate and sign in') : l('登录', 'Sign in'),
    register: l('注册', 'Sign up'),
    forgot: l('发送重置链接', 'Send reset link'),
    reset: l('更新密码', 'Update password'),
    verify: l('验证并登录', 'Verify and sign in'),
    sent: '',
    changed: '',
  }[stage]
  useEffect(() => {
    if (mode === 'register') {
      const params = new URLSearchParams(location.search)
      const preset = (params.get('email') ?? '').trim()
      if (preset) setEmail(preset)
      if (preset && params.get('mode') === 'otp') setStage('verify')
    }
    if (mode === 'reset') {
      const params = new URLSearchParams(location.hash.slice(1))
      const token = params.get('type') === 'recovery' ? params.get('access_token') : null
      // Retain this form's token in React only, including Strict Mode's effect replay.
      setRecovery((active) => active ?? (token || ''))
      if (location.hash) history.replaceState(history.state, '', location.pathname)
    }
  }, [mode])
  useEffect(() => {
    if (stage === 'verify') otp.current?.focus()
    if (stage !== 'changed') return
    const timer = setTimeout(() => router.replace('/login'), 3000)
    return () => clearTimeout(timer)
  }, [stage, router])
  useEffect(() => {
    if (!cooldown) return
    const timer = setTimeout(() => setCooldown((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  async function resend() {
    if (cooldown || sending || busy) return
    setSending(true)
    setError('')
    setResent(false)
    try {
      await auth.resendOtp(email)
      setResent(true)
      setCooldown(60)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSending(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || sending) return
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password') || '')
    setError('')
    setResent(false)
    if ((stage === 'register' || stage === 'reset') && password !== form.get('confirm')) {
      setError(l('两次输入的密码不一致。', 'Passwords do not match.'))
      return
    }
    if (needInvite && !invite.trim()) {
      setError(l('请输入邀请码。', 'Enter your invite code.'))
      return
    }
    setBusy(true)
    try {
      const address = email.trim()
      if (stage === 'login') await login(address, password, activation ? invite.trim() : undefined)
      else if (stage === 'register') {
        if ((await register(address, password, invite.trim())) === 'otp_sent') {
          setEmail(address)
          setStage('verify')
          return
        }
      } else if (stage === 'verify') await verify(address, code)
      else if (stage === 'forgot') {
        await auth.requestReset(address)
        setStage('sent')
        return
      } else if (stage === 'reset' && recovery) {
        await auth.resetPassword(recovery, password)
        setRecovery('')
        setStage('changed')
        return
      } else return
      router.replace(returnRoute(new URLSearchParams(location.search).get('next')))
    } catch (e) {
      if (e instanceof ApiError) {
        if (stage === 'reset' && e.status === 401) {
          setRecovery('')
          return
        }
        if (stage === 'register' && e.code === 'REGISTRATION_PENDING') {
          setStage('verify')
          setEmail(email.trim())
          setError(
            l(
              '验证码已发送。请先验证邮箱，之后可能需要再次填写邀请码。',
              'Check your email for a code. You may need to enter your invite again after verification.',
            ),
          )
          return
        }
        if (e.code === 'INVITE_REQUIRED' || (stage === 'verify' && e.code === 'ACTIVATION_UNAVAILABLE')) {
          const missing = e.code === 'INVITE_REQUIRED'
          setCode('')
          setInvite('')
          setActivation(missing)
          setStage('login')
          setError(
            missing
              ? l(
                  '邮箱已验证。请填写有效邀请码和原密码，完成注册。',
                  'Email verified. Enter a valid invite code and your original password.',
                )
              : l(
                  '邮箱已验证，暂时无法激活。请稍后用原密码登录。',
                  'Email verified. Please sign in again with your original password in a moment.',
                ),
          )
          return
        }
      }
      setError(errorMessage(e))
      if (stage === 'verify') {
        otp.current?.focus()
        otp.current?.select()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="auth-panel">
      {stage === 'verify' || stage === 'sent' ? (
        <MailCheck size={38} />
      ) : stage === 'changed' ? (
        <CheckCircle2 size={38} />
      ) : stage === 'reset' || stage === 'forgot' ? (
        <KeyRound size={36} />
      ) : null}
      <h1>{title}</h1>
      {stage === 'forgot' && (
        <p>
          {l('输入注册邮箱，我们会发送密码重置链接。', 'Enter your account email to receive a reset link.')}
        </p>
      )}
      {stage === 'sent' && (
        <p>
          {l('请检查邮箱和垃圾邮件文件夹。', 'Check your inbox and spam folder.')}
          <br />
          <strong>{email}</strong>
        </p>
      )}
      {stage === 'changed' && <p>{l('即将跳转到登录页。', 'Redirecting you to sign in.')}</p>}
      {stage === 'reset' && !recovery
        ? recovery === '' && (
            <>
              <Notice>{l('链接无效或已过期。', 'This link is invalid or expired.')}</Notice>
              <Link prefetch={false} className="action-link" href="/forgot-password">
                {l('重新申请', 'Request a new link')}
              </Link>
            </>
          )
        : stage !== 'sent' &&
          stage !== 'changed' && (
            <form onSubmit={submit} className="stack">
              {stage !== 'verify' && stage !== 'reset' && (
                <label className="field">
                  {l('邮箱', 'Email')}
                  <input
                    required
                    type="email"
                    name="email"
                    className="control"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      if (activation) {
                        setActivation(false)
                        setError('')
                        setInvite('')
                      }
                    }}
                    placeholder="name@example.com"
                  />
                </label>
              )}
              {needInvite && (
                <label className="field">
                  {l('邀请码', 'Invite code')}
                  <input
                    name="invite"
                    required
                    className="control"
                    value={invite}
                    onChange={(e) => setInvite(e.target.value)}
                    autoComplete="off"
                  />
                </label>
              )}
              {['login', 'reset', 'register'].includes(stage) && (
                <PasswordField current={stage === 'login'} />
              )}
              {(stage === 'reset' || stage === 'register') && <PasswordField repeat />}
              {stage === 'login' && (
                <Link prefetch={false} href="/forgot-password" className="action-link auth-forgot">
                  {l('忘记密码？', 'Forgot password?')}
                </Link>
              )}
              {stage === 'verify' && (
                <>
                  <p className="muted">
                    {l('输入发送到以下邮箱的验证码', 'Enter the code sent to')}
                    <br />
                    {email}
                  </p>
                  <input
                    ref={otp}
                    type="text"
                    aria-label={l('验证码', 'Verification code')}
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    required
                    pattern="[0-9]{6,8}"
                    className="control otp-field"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  />
                  <div className="spread">
                    <button
                      className="action-link"
                      type="button"
                      disabled={sending || busy}
                      onClick={() => {
                        setError('')
                        setResent(false)
                        setCode('')
                        setStage('register')
                      }}
                    >
                      {l('修改邮箱', 'Change email')}
                    </button>
                    <button
                      type="button"
                      className="action-link"
                      disabled={!!cooldown || sending || busy}
                      onClick={resend}
                    >
                      {l('重新发送', 'Resend')} {cooldown > 0 && cooldown + 's'}
                    </button>
                  </div>
                </>
              )}
              {resent && <Notice tone="success">{l('验证码已重新发送。', 'Code resent.')}</Notice>}
              <Notice>{error}</Notice>
              <Button type="submit" busy={busy} className="primary full large" disabled={sending}>
                {submitLabel}
              </Button>
            </form>
          )}
      <footer>
        {stage === 'login' ? (
          <>
            {l('还没有账号？', 'New here? ')}
            <Link prefetch={false} href="/register" className="action-link">
              {l('注册', 'Create an account')}
            </Link>
          </>
        ) : (
          <Link prefetch={false} href="/login" className="action-link">
            {l('返回登录', 'Back to sign in')}
          </Link>
        )}
      </footer>
    </section>
  )
}
