const messages: Array<[RegExp, string, string]> = [
  [
    /^ACCOUNT_CHANGED$/,
    '该账号的邮箱已变更，请刷新后重新确认。',
    'The email changed. Refresh the list before removing this account.',
  ],
  [
    /^KEY_ENCRYPTION_REQUIRED$/,
    '请先在后端配置 API_KEY_ENCRYPTION_KEY，再添加密钥。',
    'Configure API_KEY_ENCRYPTION_KEY on the server before adding a key.',
  ],
  [
    /^KEY_CHANGE_UNCONFIRMED$/,
    '尚未确认修改结果。请先刷新密钥列表，再决定是否重试。',
    'The change is unconfirmed. Refresh the key list before trying again.',
  ],
  [/^KEY_LABEL_CONTAINS_CREDENTIAL$/, '请勿在名称中填写密钥。', 'Keep the key out of its displayed label.'],
  [/^TRANSLATION_UNAVAILABLE$/, '翻译暂时不可用，请重试。', 'Translation unavailable. Try again.'],
  [
    /^NO_STUDY_MATERIAL$/,
    '当前范围没有可用资料，请更换范围。未扣积分。',
    'No usable material in this selection. Choose another source. No credits charged.',
  ],
  [
    /^SUBMISSION_MISMATCH$/,
    '试卷或答案已更改，请先检查上次交卷结果。',
    'Review the earlier submission before changing the answers.',
  ],
  [/^SUBMISSION_IN_PROGRESS$/, '这份试卷正在批改中。', 'This paper is being graded.'],
  [/^SESSION_CHANGED$/, '当前账号已切换，请重试。', 'You switched accounts. Try again.'],
  [
    /invalid login credentials|invalid email or password/i,
    '邮箱或密码有误，请重新输入。',
    'Check your email and password and try again.',
  ],
  [
    /email not (?:confirmed|verified)/i,
    '请先使用邮件里的验证码验证邮箱。',
    'Verify your email with the code we sent.',
  ],
  [
    /already (?:been )?(registered|verified|confirmed)/i,
    '该邮箱已注册，请尝试登录。',
    'This email is already registered. Try signing in.',
  ],
  [
    /invalid or expired verification code/i,
    '验证码不正确或已过期，请检查或重新发送。',
    'Check the code or request a new one.',
  ],
  [/invalid invite code/i, '邀请码无效，请检查后重试。', 'Check your invite code and try again.'],
  [
    /invite code has already been used/i,
    '这个邀请码已用完，请换一个。',
    'This invite has no uses left. Try a different code.',
  ],
  [
    /invite code (has )?expired/i,
    '邀请码已过期，请换一个。',
    'This invite has expired. Try a different code.',
  ],
  [/^INVITE_REQUIRED$/, '请使用有效邀请码完成注册。', 'Finish signing up with a valid invite code.'],
  [/^REGISTRATION_PENDING$/, '请先验证邮箱，再继续完成注册。', 'Check your email to finish signing up.'],
  [
    /^ACTIVATION_UNAVAILABLE$/,
    '暂时无法确认账号状态，请稍后再试。',
    'We could not confirm your account status. Please try again later.',
  ],
  [
    /^PASSWORD_REJECTED$/,
    '请换一个更强的密码，避免使用旧密码。',
    'Try a stronger password that you haven’t used before.',
  ],
  [
    /^RESET_UNCONFIRMED$/,
    '暂时无法确认修改结果。请先用新密码登录，必要时再申请重置。',
    'The update could not be confirmed. Try signing in with the new password before requesting another link.',
  ],
  [/reset link is invalid/i, '链接已失效，请重新申请重置密码。', 'Request a new password reset link.'],
  [/password must be at least/i, '密码至少需要 8 个字符。', 'Use at least 8 characters for your password.'],
  [
    /network disconnected|server disconnected|failed to fetch/i,
    '网络连接中断，请检查网络后重试。',
    'Check your connection and try again.',
  ],
  [
    /expired token|token expired|token validation failed|invalid token|missing authorization/i,
    '登录已过期，请重新登录。',
    'Your session has expired. Sign in again.',
  ],
  [
    /storage upload failed|bucket/i,
    '上传失败，请检查文件后重试。',
    'Upload failed. Check the file and try again.',
  ],
  [/timeout|timed out/i, '本次请求超时，请稍后重试。', 'The request timed out. Try again in a moment.'],
]

/** Convert provider errors into an action. Never render a raw array of validation errors. */
export function humanizeError(
  raw: unknown,
  status?: number,
  english = typeof document !== 'undefined' && document.documentElement.lang === 'en',
): string {
  const detail = typeof raw === 'string' ? raw.trim() : ''
  const msg = messages.find(([pattern]) => pattern.test(detail))
  if (msg) return msg[english ? 2 : 1]
  if (status === 422) return english ? 'Check the required fields and try again.' : '请检查填写的内容后重试。'
  if (status === 429)
    return english ? 'Too many attempts. Try again in a moment.' : '操作太频繁，请稍后重试。'
  if (status && status >= 500)
    return english ? 'The service is unavailable. Please try again shortly.' : '服务暂时不可用，请稍后重试。'
  return detail || (english ? 'Request failed. Please try again.' : '本次操作未完成，请重试。')
}
