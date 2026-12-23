# Exam Master 前端

[产品与启动](../README.md) · [留学生学习流程](../docs/留学生体验.md) · [模块和计费规则](../PROJECT_CONTEXT.md) · [界面图册](../docs/preview/index.html) · [发布清单](../docs/发布与验证.md)

使用 Next.js App Router、React、TypeScript 和 pnpm。以下命令在 `frontend` 下执行，验证环境为 Node.js 24 和 pnpm 11。

```sh
pnpm install --frozen-lockfile
pnpm preview
```

打开 [交互预览](http://127.0.0.1:3212/__preview/)。`preview/server.mjs` 只监听本机回环地址，使用独立构建和内存样例。编辑的课程、订单和样例图片会在重启或重置后丢失，浏览器里仍可能有草稿。单次预览请求上限 14 MiB。请使用虚构内容，勿输入真实密钥或密码。

## 在开发环境修改

复制 [.env.example](.env.example) 到 `.env.local`，启动自己的测试 API 后运行 `pnpm dev --hostname 127.0.0.1`。本机请求经 `/gateway` 代理至 API。使用本地 Next.js 代理时，大文件还会受到代理的请求体限制。正式环境直接给浏览器配置 API 域名。

| 修改内容 | 从这里开始 |
| --- | --- |
| 路由、页面入口和旧链接 | [src/app](src/app) |
| 字体、颜色、材质、键盘焦点、通用控件 | [src/design](src/design)，先看 [tokens.css](src/design/tokens.css) 和 [ui.tsx](src/design/ui.tsx) |
| 学习与管理流程 | [src/features](src/features)，课程模块只在进入相应视图时加载 |
| 两种课名、搜索与术语 | [src/lib/course-names.ts](src/lib/course-names.ts) 和 [src/features/knowledge](src/features/knowledge) |
| 中英答案、旧题补译和单语题干 | [src/features/bilingual](src/features/bilingual) 和 [Translation](src/features/exams/Translation.tsx) |
| 课堂、复习任务和大纲双语对照 | [Reading](src/features/bilingual/Reading.tsx)、[课堂播放](src/features/classroom/Player.tsx)和[考试时间](src/features/workspace/calendar.ts) |
| 英文试答和问答 | [TermCard](src/features/flashcards/TermCard.tsx)、[ReviewForm](src/features/ask/ReviewForm.tsx)和[草稿隔离](src/features/ask/useComposers.ts) |
| 跨课资料库、续学、时区和日历 | [LibraryHub](src/features/resources/LibraryHub.tsx)、[src/features/workspace](src/features/workspace) 与 [日期选择](src/design/DateTimeField.tsx) |
| 请求、登录续期、流式输出和错误 | [src/lib/http](src/lib/http) |
| 同源接口、课堂制作与旧请求转接 | [src/server](src/server) 与 [src/app/api](src/app/api) |
| 交互预览、图册与传输量统计 | [preview](preview)，与正式路由分离 |

新增课程功能时，为它保留独立的视图、组件与状态。复用身份、课程、选材、积分和弹窗能力。提交后暂时无法确认结果时，保留请求编号或本地草稿，先向服务端查询状态。更换账号或课程后，不沿用上一位用户的答案和编辑上下文。

## 本地检查

```sh
pnpm check
pnpm test:preview
pnpm exec playwright install chromium webkit
pnpm test:e2e
PW_ENGINE=webkit pnpm test:e2e
pnpm test:a11y
```

- `pnpm test:e2e` 默认在 3211 启动开发服务，`PLAYWRIGHT_URL` 可指向自己的本机测试服务。`pnpm test:a11y` 单独构建并占用 3213。
- 需要更新图册时运行 `pnpm gallery`。该命令会重写 [docs/preview](../docs/preview) 中的页面目录与截图，可用 `node preview/check-gallery.mjs` 在 Chromium、WebKit 离线检查两套图片、五种屏宽、搜索、键盘和弹层焦点。
- 导出单独可打开的网页时，运行 `node preview/export-gallery.mjs ../ExamMaster.html`。目标文件应为新文件。再执行 `node preview/check-gallery.mjs ../ExamMaster.html` 验证内嵌资源。
- 提交前从仓库根目录运行 `bash scripts/verify.sh --browser`。它先做代码与契约检查，再用正式构建跑两个浏览器和四个屏幕尺寸。
- 需要测量首屏脚本和样式时，使用 [相同环境和命令](../docs/发布与验证.md#传输量)。不要把模拟接口的延迟用于生产性能结论。

## 发布配置

在构建前提供 `NEXT_PUBLIC_API_URL`、`NEXT_PUBLIC_SITE_URL` 和服务端的 `BACKEND_URL`。移除本机专用的 `EXAM_DEV_PROXY`、`EXAM_LOCAL_PREVIEW` 与 `EXAM_INSPECTION`。课堂制作需要另配服务端的 `DEFAULT_MODEL` 及对应供应商凭据。`NEXT_PUBLIC_*` 会暴露给浏览器，只能存放公开信息。

正式构建与启动使用 `pnpm build` 和 `pnpm start`。前端与 API 分开发布，数据库迁移、会话、对象存储与真实付款回调均需在测试环境单独核验。
