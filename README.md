# Exam Master

为在英文环境上课和考试的学生设计。按课号、英文名或中文名找到课程，用英文试答，翻面查看英文参考答案和中文解析。教师和运营人员在管理端维护课程内容、文件、账号与积分。

[两门课实测](docs/留学生实测.md) · [留学生学习流程](docs/留学生体验.md) · [打开离线图册](docs/preview/index.html) · [架构与模块](PROJECT_CONTEXT.md) · [接口索引](docs/api.md) · [验证与发布](docs/发布与验证.md) · [变更文件](docs/变更文件.md)

![学生课程总览，桌面浅色](docs/preview/screens/dashboard-desktop.webp)

## 先看产品

首次检出先运行 `(cd frontend && pnpm install --frozen-lockfile)`。之后在 macOS 双击 [预览.command](scripts/预览.command)，或运行 `cd frontend && pnpm preview`。浏览器打开 [本机预览](http://127.0.0.1:3212/__preview/)。顶部可以切换身份、页面、手机宽度和深浅色。首次启动会在本地构建。

- 从[学生首页](http://127.0.0.1:3212/__preview/?page=dashboard)进入 COMP9517 Computer Vision 计算机视觉，试写一句英文，翻面对照。选择「转到 AI 润色」后，仍可改写、取消或核对费用再发送。
- 在[跨课资料库](http://127.0.0.1:3212/__preview/?page=library)输入 `COMP 9517 Week 2` 找到[两页双语实验讲义](frontend/preview/fixtures/sobel-lab.pdf)。翻到第 2 页，在预览里记本课笔记，限定这份文件提问或出题。答错可直接重练，整卷交卷前能跳回空题或标记题。回到总览可继续学习、核对两地考试时间或下载全部考试日历。
- 打开历年试卷，尝试作答和交卷。在同一门课内打开 AI 问答或多页笔记。大纲、计划和课堂可开启中英对照。
- 切到管理端，审核资料、预览课程内容并查看订单。预览的账号、课程和回执均为示例。
- 预览不需要 Supabase、模型、邮件或支付账号。请勿输入真实密钥、密码或上传真实资料。服务重启会恢复内存样例，本浏览器可能仍有草稿。

离线图册有 38 个页面或操作状态，提供桌面浅色与手机深色截图。直接在文件管理器打开 `docs/preview/index.html` 即可浏览，不依赖服务器。

[从找资料到考前复习](docs/留学生实测.md)记录同一位样例学生在两门课中的操作。可在 `frontend` 中运行 `node preview/journey.mjs --evidence`，用四种视口重放，并[导出独立实测报告](docs/留学生实测.md#怎样复核)。

## 从新检出开始

开发和验证使用 Python 3.12、Node.js 24、pnpm 11 与 npm。使用 Python 虚拟环境，前端使用 `pnpm-lock.yaml`。下列命令从仓库根目录开始执行。

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements-dev.txt
(cd backend/tests/sql && npm ci --ignore-scripts --no-audit --no-fund)
(cd frontend && pnpm install --frozen-lockfile)
bash scripts/verify.sh
```

只想体验产品时，只需安装前端依赖并启动预览。要验证两个浏览器的页面和操作，再执行以下命令。

```sh
(cd frontend && pnpm exec playwright install chromium webkit)
bash scripts/verify.sh --browser
```

## 连接自己的测试环境

1. 准备独立的 Supabase 项目。在空项目按完整文件名字典序执行 `backend/migrations/*.sql`，保留同号脚本。已有数据库请先看[升级步骤](docs/发布与验证.md)。使用 `backend/scripts/verify_schema.sql` 只读检查关键结构和权限。
2. 把 [backend/.env.example](backend/.env.example) 复制为 `backend/.env`，填写测试项目的 URL、匿名密钥、服务端密钥和管理密钥。通过测试项目单独配置访客、付款和模型。在线下没有这些凭据时使用本机预览。
3. 把 [frontend/.env.example](frontend/.env.example) 复制为 `frontend/.env.local`。本机开发经 `/gateway` 连接端口 8005。浏览器公开配置里不能放凭据。
4. 在两个终端分别启动 API 和前端，访问 [开发首页](http://127.0.0.1:3000)。

```sh
(cd backend && ../.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8005 --workers 1)
```

```sh
(cd frontend && pnpm dev --hostname 127.0.0.1 --port 3000)
```

## 交付边界

本次升级包含 038 至 052 共 15 份新增数据库迁移。上线前需要处理持久化目录、身份权限、存储签名与密钥。请按[验证与发布](docs/发布与验证.md)在测试环境演练，核对真实服务后再切换流量。

旧项目说明及原视觉资源保留在 [docs/history](docs/history/)。历史文档中描述的入口和启动方式仅用于追溯。
