# Exam Master 接口索引

当前 FastAPI 应用有 123 条路径、142 项操作。字段、请求体和响应结构见 [OpenAPI JSON](../openapi.json) 和 [YAML](api.yaml)。

在 `backend` 目录运行 `python -m scripts.export_api` 可离线更新三个文件。加上 `--check` 只检查是否一致。

登录接口使用 `Authorization: Bearer <token>`，访客权限受限。管理请求使用 `X-Admin-Secret`。写入课堂制作进度还需要 `X-Studio-Writer`。表格列出身份入口，业务权限和请求校验仍由各处理器执行。

生成与交卷支持 `Idempotency-Key`。客户端在回执不确定时先查原请求结果，避免重复计费。积分不足返回 HTTP 402，含 `balance` 和 `required`。

这里列出 FastAPI 的路径。Next.js 的同源转发与课堂制作入口位于 [frontend/src/app/api](../frontend/src/app/api)。

## 运行状态

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/health` | Health Check | 公开入口 |

## 账号与会话

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/auth/me` | Me | 登录 |
| `POST` | `/auth/guest-token` | Guest Token | 公开入口 |
| `POST` | `/auth/login` | Login | 公开入口 |
| `POST` | `/auth/logout` | Logout | 登录 |
| `POST` | `/auth/refresh` | Refresh | 刷新令牌 |
| `POST` | `/auth/register` | Register | 公开入口 |
| `POST` | `/auth/request-reset` | Request Reset | 公开入口 |
| `POST` | `/auth/resend-otp` | Resend Signup Otp | 公开入口 |
| `POST` | `/auth/reset-password` | Reset Password | 重置令牌 |
| `POST` | `/auth/verify-otp` | Verify Otp | 公开入口 |

## 课程

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/courses/{course_id}` | Get Course By Id | 登录 |
| `GET` | `/courses` | Get Courses | 登录 |

## 选课

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/enrollments/check/{course_id}` | Check Enrollment | 登录 |
| `GET` | `/enrollments/status` | Get Status | 登录 |
| `GET` | `/enrollments` | List My Enrollments | 登录 |
| `POST` | `/enrollments` | Enroll Course | 登录 |

## 资料

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `DELETE` | `/courses/{course_id}/artifacts/{artifact_id}` | Delete Artifact Route | 登录 |
| `GET` | `/courses/{course_id}/artifacts/{artifact_id}/link` | Material Link | 登录 |
| `GET` | `/courses/{course_id}/artifacts` | Get Artifacts | 登录 |
| `PATCH` | `/courses/{course_id}/artifacts/{artifact_id}/doc-type` | Update Artifact Doc Type | 登录 |
| `POST` | `/courses/{course_id}/artifacts/unlock-all` | Unlock All Artifacts | 登录 |
| `POST` | `/courses/{course_id}/artifacts/url` | Add Url Artifact | 登录 |
| `POST` | `/courses/{course_id}/artifacts/{artifact_id}/unlock` | Unlock Artifact | 登录 |
| `POST` | `/courses/{course_id}/artifacts` | Upload Artifact | 登录 |

## 资料分组

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `DELETE` | `/courses/{course_id}/scope-sets/{scope_set_id}` | Del Scope Set | 登录 |
| `GET` | `/courses/{course_id}/scope-sets/{scope_set_id}` | Get Scope Set By Id | 登录 |
| `GET` | `/courses/{course_id}/scope-sets` | Get Scope Sets | 登录 |
| `PATCH` | `/courses/{course_id}/scope-sets/{scope_set_id}` | Patch Scope Set | 登录 |
| `POST` | `/courses/{course_id}/scope-sets` | Post Scope Set | 登录 |
| `PUT` | `/courses/{course_id}/scope-sets/{scope_set_id}/items` | Put Scope Set Items | 登录 |

## 文件文本

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/courses/{course_id}/content` | Get Course Content | 登录 |

## 课程内容

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/courses/{course_id}/course-content/{content_type}/admin` | Admin Get Content | 管理密钥 |
| `GET` | `/courses/{course_id}/course-content/{content_type}/status` | Get Content Status | 登录 |
| `GET` | `/courses/{course_id}/course-content/{content_type}` | Get Content For User | 登录 |
| `POST` | `/courses/{course_id}/course-content/{content_type}/refine` | Admin Refine Content | 管理密钥 |
| `POST` | `/courses/{course_id}/course-content/{content_type}/unlock` | Unlock Content | 登录 |
| `PUT` | `/courses/{course_id}/course-content/{content_type}/admin` | Admin Update Content | 管理密钥 |

## 生成与问答

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/courses/{course_id}/job-requests/{request_id}` | Get Submission | 登录 |
| `GET` | `/courses/{course_id}/jobs/{job_id}` | Get Job Status | 登录 |
| `POST` | `/courses/{course_id}/generate/ask-image/file/{artifact_id}` | Ask Image About File | 登录 |
| `POST` | `/courses/{course_id}/generate/ask-image` | Ask Image | 登录 |
| `POST` | `/courses/{course_id}/generate/ask/file/{artifact_id}/stream` | Ask About File | 登录 |
| `POST` | `/courses/{course_id}/generate/ask/stream` | Ask Question Stream | 登录 |
| `POST` | `/courses/{course_id}/generate/ask` | Ask Question | 登录 |
| `POST` | `/courses/{course_id}/generate/flashcards` | Gen Flashcards | 登录 |
| `POST` | `/courses/{course_id}/generate/quiz` | Gen Quiz | 登录 |
| `POST` | `/courses/{course_id}/generate/translate` | Translate Texts | 登录 |
| `POST` | `/generate/explain-with-image` | Explain Image | 登录 |

## 生成记录

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `DELETE` | `/courses/{course_id}/outputs/{output_id}` | Del Output | 登录 |
| `GET` | `/courses/{course_id}/outputs/{output_id}` | Get Output By Id | 登录 |
| `GET` | `/courses/{course_id}/outputs` | Get Outputs | 登录 |

## 试卷与作答

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `DELETE` | `/exam/mistakes/{question_id}` | Delete Mistake | 登录 |
| `GET` | `/courses/{course_id}/exam/favorites` | List Course Favorites | 登录 |
| `GET` | `/courses/{course_id}/exam/mistakes` | List Course Mistakes | 登录 |
| `GET` | `/courses/{course_id}/exam/mock/sessions` | List Mock Sessions | 登录 |
| `GET` | `/courses/{course_id}/exam/past-exams` | List Past Exams | 登录 |
| `GET` | `/courses/{course_id}/exam/questions` | Get Questions | 登录 |
| `GET` | `/courses/{course_id}/exam/submissions/{request_id}` | Get Submission | 登录 |
| `GET` | `/exam/favorites` | List All Favorites | 登录 |
| `GET` | `/exam/mistakes` | List All Mistakes | 登录 |
| `PATCH` | `/exam/mistakes/{question_id}/master` | Master Mistake | 登录 |
| `POST` | `/courses/{course_id}/exam/answer-image` | Upload Answer Image | 登录 |
| `POST` | `/courses/{course_id}/exam/favorites/{question_id}` | Toggle Favorite | 登录 |
| `POST` | `/courses/{course_id}/exam/mock/generate` | Generate Mock | 登录 |
| `POST` | `/courses/{course_id}/exam/past/{artifact_id}/unlock` | Unlock Past Exam | 登录 |
| `POST` | `/courses/{course_id}/exam/submit` | Submit Answers | 登录 |

## 闪卡错题

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `DELETE` | `/courses/{course_id}/flashcard-mistakes/{mistake_id}` | Delete Mistake | 登录 |
| `GET` | `/courses/{course_id}/flashcard-mistakes` | List Mistakes | 登录 |
| `GET` | `/courses/{course_id}/review-count` | Review Count | 登录 |
| `GET` | `/flashcard-mistakes` | List All Mistakes | 登录 |
| `PATCH` | `/courses/{course_id}/flashcard-mistakes/{mistake_id}` | Update Status | 登录 |
| `POST` | `/courses/{course_id}/flashcard-mistakes` | Add Mistake | 登录 |

## 间隔复习

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/review/progress` | Get Progress | 登录 |
| `GET` | `/review/settings` | Get Settings | 登录 |
| `POST` | `/review/progress` | Save Progress | 登录 |
| `POST` | `/review/settings` | Save Settings | 登录 |
| `POST` | `/review/today_plan` | Get Today Plan | 登录 |

## 考试计划

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/courses/{course_id}/planner` | Get Plan | 登录 |
| `POST` | `/courses/{course_id}/planner/toggle` | Toggle Item | 登录 |

## 私有图片

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/media/{kind}/{scope}/{filename}/link` | Renew Image | 登录 |

## 笔记

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/notes/block/pages` | Get Block Note Pages | 登录 |
| `GET` | `/notes/block` | Get Block Note | 登录 |
| `POST` | `/notes/block/upload` | Upload Block Image | 登录 |
| `PUT` | `/notes/block` | Upsert Block Note | 登录 |

## 互动课堂

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/classroom/jobs/{job_id}` | Poll Job | 登录 |
| `GET` | `/classroom/list/{course_id}` | List Course Classrooms | 登录 |
| `GET` | `/classroom/{classroom_id}` | Get Classroom Detail | 登录 |
| `POST` | `/classroom/generate` | Start Classroom Generation | 登录 |

## 课堂制作

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/studio/jobs/{job_id}/classroom` | Read Studio Lesson | 登录 |
| `GET` | `/studio/jobs/{job_id}` | Studio Job Status | 登录 |
| `PATCH` | `/studio/jobs/{job_id}` | Save Studio Step | 登录及写入凭据 |
| `POST` | `/studio/jobs/{job_id}/translate` | Translate Studio Text | 登录 |
| `POST` | `/studio/jobs` | Start Studio Job | 登录 |

## 反馈

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/admin/feedback/ai-summary` | Ai Feedback Summary | 管理密钥 |
| `GET` | `/admin/feedback` | List Feedback | 管理密钥 |
| `PATCH` | `/admin/feedback/{feedback_id}` | Update Feedback Status | 管理密钥 |
| `POST` | `/feedback` | Submit Feedback | 登录 |

## 积分与支付

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `GET` | `/credits/balance` | Get Balance | 登录 |
| `GET` | `/credits/transactions` | Get Transactions | 登录 |
| `POST` | `/credits/check` | Check Credits | 登录 |
| `POST` | `/credits/checkout` | Create Checkout | 登录 |
| `POST` | `/credits/deduct` | Deduct Credits | 登录 |
| `POST` | `/credits/webhook` | Stripe Webhook | Stripe 签名 |

## 管理后台

| 方法 | 路径 | 操作 | 身份入口 |
| --- | --- | --- | --- |
| `DELETE` | `/admin/api-keys/{key_id}` | Delete Api Key | 管理密钥 |
| `DELETE` | `/admin/artifacts/{artifact_id}` | Admin Delete Artifact | 管理密钥 |
| `DELETE` | `/admin/courses/{course_id}` | Admin Delete Course | 管理密钥 |
| `DELETE` | `/admin/invites/{invite_id}` | Delete Invite | 管理密钥 |
| `DELETE` | `/admin/planner/{course_id}` | Admin Delete Blueprint | 管理密钥 |
| `DELETE` | `/admin/questions/{question_id}` | Delete Question | 管理密钥 |
| `DELETE` | `/admin/users/{user_id}` | Admin Delete User | 管理密钥 |
| `GET` | `/admin/api-keys` | List Api Keys | 管理密钥 |
| `GET` | `/admin/artifacts/{artifact_id}/questions` | List Artifact Questions | 管理密钥 |
| `GET` | `/admin/artifacts` | List Pending Artifacts | 管理密钥 |
| `GET` | `/admin/courses/{course_id}/extraction-status` | Get Extraction Status | 管理密钥 |
| `GET` | `/admin/courses` | Admin List Courses | 管理密钥 |
| `GET` | `/admin/credit-orders` | Admin List Credit Orders | 管理密钥 |
| `GET` | `/admin/invites` | List Invites | 管理密钥 |
| `GET` | `/admin/planner/{course_id}` | Admin Get Blueprint | 管理密钥 |
| `GET` | `/admin/users/credits` | Admin Get User Credits | 管理密钥 |
| `GET` | `/admin/users` | Admin List Users | 管理密钥 |
| `PATCH` | `/admin/api-keys/{key_id}/activate` | Activate Api Key | 管理密钥 |
| `PATCH` | `/admin/artifacts/{artifact_id}/approve` | Approve Artifact | 管理密钥 |
| `PATCH` | `/admin/artifacts/{artifact_id}/doc-type` | Update Artifact Doc Type | 管理密钥 |
| `PATCH` | `/admin/artifacts/{artifact_id}/reject` | Reject Artifact | 管理密钥 |
| `PATCH` | `/admin/artifacts/{artifact_id}/week` | Update Artifact Week | 管理密钥 |
| `PATCH` | `/admin/courses/{course_id}/exam-date` | Admin Set Exam Date | 管理密钥 |
| `POST` | `/admin/api-keys` | Create Api Key | 管理密钥 |
| `POST` | `/admin/artifacts/{artifact_id}/extract-questions` | Extract Questions For Artifact | 管理密钥 |
| `POST` | `/admin/courses/{course_id}/artifacts/url` | Admin Add Url | 管理密钥 |
| `POST` | `/admin/courses/{course_id}/artifacts` | Admin Upload File | 管理密钥 |
| `POST` | `/admin/courses/{course_id}/exam-date` | Admin Set Exam Date Post | 管理密钥 |
| `POST` | `/admin/courses/{course_id}/extract-all-questions` | Extract All Questions For Course | 管理密钥 |
| `POST` | `/admin/courses/{course_id}/reindex` | Reindex Course | 管理密钥 |
| `POST` | `/admin/courses` | Admin Create Course | 管理密钥 |
| `POST` | `/admin/credit-orders/{order_id}/mark-paid` | Admin Mark Order Paid | 管理密钥 |
| `POST` | `/admin/credits/grant` | Admin Grant | 管理密钥 |
| `POST` | `/admin/invites` | Create Invite | 管理密钥 |
| `POST` | `/admin/questions/translate` | Translate Extracted Solution | 管理密钥 |
| `POST` | `/admin/users/{user_id}/confirm-email` | Admin Confirm User Email | 管理密钥 |
| `POST` | `/admin/users/{user_id}/credits/adjust` | Admin Adjust User Credits | 管理密钥 |
| `PUT` | `/admin/planner/{course_id}` | Admin Upsert Blueprint | 管理密钥 |
