# Exam Master 项目地图

[启动方式](README.md) · [留学生学习流程](docs/留学生体验.md) · [实测与验收](docs/留学生实测.md) · [离线图册](docs/preview/index.html) · [发布和回归清单](docs/发布与验证.md) · [接口契约](docs/api.md)

这套应用帮助学生把课程资料变成练习，并把答题和回想结果带回复习计划。管理端维护共享内容、支付记录和访问权限。前端使用 Next.js App Router 与 React，后端使用 FastAPI、PostgreSQL、Supabase Auth 和私有对象存储。学习生成任务由应用后台工作器领取。

## 维护时优先保留的十项行为

1. 已有路由和可分享课程链接继续可用。`view` 决定当前模块，`mode` 决定考试子视图。课程入口只负责查找、权限、加载与切换。
2. 闪卡、随堂练习、整卷考试、阅读与错题分别管理状态。切换课程或身份不得串题、串页或写入他人记录。
3. 以服务端核验后的身份和权限为准。访客使用只读示例，管理密钥只在管理端当前会话中使用，模型密钥留在服务端。
4. 选课、解锁、生成、交卷和充值以持久化回执或账本为准。网络中断时先查原请求，避免再扣款。未确认、失败和退款有各自的状态。
5. 课程文件分所有者、审核状态和已解锁权限。资料分组只决定选材范围。文件链接续取不会产生新购买，私有引用打开时重新检查访问权。
6. 明确要求基于某份材料答题时，缺资料要提示用户。不同来源的问答上下文分开，找不到指定分组时不能自动扩大检索范围。
7. 笔记按用户、课程或全局、页码定位。保存失败时保留当前草稿与重试入口，重载或切页不能把内容写到另一页。
8. 付费生成任务归创建者所有。工作器按领取标识提交结果，课堂预扣失败有退款流程。课堂制作与学生从资料生成课堂分别处理。
9. 桌面与手机、中文与英文、浅色与深色都需要可用。键盘可到达主要功能，弹窗关闭恢复焦点，允许浏览器缩放并尊重减少动效设置。
10. 旧接口通过契约测试，数据库更新通过迁移。预览和测试使用假账号、临时数据库和模拟外部服务，不需要生产密钥。

## 从一次操作到持久化结果

```mermaid
flowchart TD
    Browser["浏览器"] --> Pages["页面入口与课程导航"]
    Pages --> Work["课程总览、资料、笔记与复习"]
    Pages --> Exercise["闪卡、练习、考试与课堂"]
    Pages --> Admin["管理后台"]
    Work & Exercise & Admin --> Http["类型化请求、续期与错误处理"]
    Http --> API["FastAPI 路由、身份与权限"]
    Http --> Next["Next.js 同源转接与独立课堂制作"]
    Next --> API
    API --> Domain["课程、资料、作答和积分服务"]
    API --> Queue["持久化生成任务"]
    Queue --> Worker["后台工作器"]
    Worker --> Context["选材、检索与生成"]
    Context --> LLM["模型服务"]
    Next --> LLM
    Domain --> Auth["Supabase Auth"]
    Domain --> Store["对象存储与限时链接"]
    Domain --> DB["PostgreSQL 事务、内容与回执"]
    Worker --> DB
    Context --> Index["全文检索与 Chroma"]
    Stripe["Stripe 支付通知"] --> API
```

以交卷为例，浏览器在提交前写下请求编号和草稿。后端核验课程与试卷访问权，按编号领取提交，保存整卷结果与扣费记录。响应丢失时客户端以同一编号查询，拿到回执后再清除草稿。生成任务也有自己的请求编号和结果查询入口。

## 路由与职责

所有课程行的地址前缀为 `/courses/[id]?view=`。`files`、`exam`、`mistakes`、`summary`、`outline` 等旧别名由 [navigation.ts](frontend/src/lib/navigation.ts) 解析。

| 入口 | 前端实现 | 服务端与存储 |
| --- | --- | --- |
| `/`、`/home` | [landing](frontend/src/features/landing) 的公开首页、交互闪卡和常见问题 | 选择体验后领取访客会话 |
| `/login`、`/register`、`/forgot-password`、`/reset-password` | [auth](frontend/src/features/auth) 和 [会话](frontend/src/lib/session.ts) | 邀请码、验证码、认证、刷新、密码恢复 |
| `/dashboard` | [workspace](frontend/src/features/workspace) 的中英搜索、上次进度、多场考试日历、选课、反馈和侧栏 | 学期、选课上限、余额和课程权限。续学位置在本浏览器按用户保存 |
| `/library` | [跨课程资料库](frontend/src/features/resources/LibraryHub.tsx) 和 [对照笔记](frontend/src/features/resources/FileReaderView.tsx) | 复用已选课资料权限，跨课程、周次、类型和可见状态查找 |
| `resources`、`/files/[courseId]/[artifactId]` | [resources](frontend/src/features/resources) 与 [sources](frontend/src/features/sources) | 文件、分组、短期访问链接、单个与批量解锁 |
| `flashcards` | [flashcards](frontend/src/features/flashcards) | 选材生成、选择历史组、英文试答和双语核对。只保存掌握状态及原题错题记录 |
| `quiz`、`quiz&mode=practice` | [exams](frontend/src/features/exams) | [exams 服务](backend/app/services/exams) 的真题提取、模拟卷、批改、收藏和作答回执 |
| `notes-and-mistakes`、`/mistakes` | [mistakes](frontend/src/features/mistakes) | 闪卡、练习、真题与模拟题的待复习队列、重练和收藏 |
| `planner` | [planner](frontend/src/features/planner) | 以设备时区计算考试日历，读取管理员蓝图、勾选和恢复进度 |
| `course-summary` | [knowledge](frontend/src/features/knowledge) | 分别发布和解锁知识摘要与大纲，支持按周查看及间隔复习 |
| `classroom`、`/classroom/[lessonId]` | [classroom](frontend/src/features/classroom) | 从资料生成课堂、进度查询、课件、交互题、白板与独立课堂播放 |
| 工作台的问答、笔记 | [windows](frontend/src/features/windows)、[ask](frontend/src/features/ask)、[notes](frontend/src/features/notes) | 文字流、图片、引用、20 页笔记本与草稿恢复 |
| `/credits` | [credits](frontend/src/features/credits) | 套餐、明细、支付回调、补发与订单核对 |
| `/admin` | [admin](frontend/src/features/admin) | [管理路由](backend/app/routers/admin) 的课程、资料、内容、用户、邀请码、反馈、订单和 API 密钥 |

## 代码从哪里读

- [界面基础](frontend/src/design)统一字体、空间、材质、焦点与深浅色。图标和课程封面位于 [public](frontend/public)。各屏自己的布局和数据规则跟随模块。
- [双语答案](frontend/src/features/bilingual)处理英中内容、单一判分键和历史补译。[生成格式](backend/app/services/bilingual.py)与原有字段兼容。补译按会话与课程分隔，独立课堂验证任务所有权，管理端验证当前密钥。英文试答默认保存在当前卡片组件内。主动打开[试答润色](frontend/src/features/ask/ReviewForm.tsx)后会复制到当前课程的独立输入框。点发送后才使用普通问答的积分和保存机制，只发送原题、修改后的试答、批改指令和选择的资料范围，排除之前的聊天、草稿和附件。
- [对照阅读](frontend/src/features/bilingual/Reading.tsx)按需翻译大纲、计划和课堂要点，只读取可见的文字。后台接收原有任务和知识点编号。复习计划中的每日任务按设备时区分配，已知校区单独显示悉尼的开考时刻。
- [前端请求层](frontend/src/lib/http)集中处理认证、续期、取消、流式事件和结构化错误。完整登录跳转只保留允许的站内地址和导航参数。大编辑器与课程模块按需加载。
- [应用工厂](backend/app/main.py)创建独立的会话缓存、管理权限和工作器生命周期。[路由表](backend/app/api.py)注册入口，[业务服务](backend/app/services)负责事务、存储和外部服务。
- [学习生成](backend/app/harness)按任务准备上下文、调用模型并处理输出。[检索](backend/app/services/retrieval)以数据库中的有效材料为准，支持关键词和向量查询。嵌入式 Chroma 在同一个数据目录使用一个写进程。
- [单份资料](frontend/src/features/resources/FilePractice.tsx)从已选课、已审核、有权限的文件进入问答和生成。文字与图片接口都校验课程和材料，限定检索不会回退到其他文件。按文件保存问答上下文。向笔记本传入课程号，收起与关窗共用原保存队列。
- [PDF 逐页阅读](frontend/src/features/resources/pdf.ts)由浏览器渲染，版本匹配的工作线程和字体从本站按需加载。[构建脚本](frontend/scripts/pdf-assets.mjs)从锁定的依赖准备静态文件。会话中只保留按账号、课程和文件区分的页码。私有文件读取失败后重试需重新核验访问权。
- [练习进度](frontend/src/features/exams/practiceSet.ts)在当前标签页记录原题下标和选项。[未同步标记](frontend/src/features/mistakes/pendingMarks.ts)只存题号、状态和版本。跨来源重练保留最初的课程和题号。复习计划按设备本地日期显示当天完成的任务，考试日历保留校区的实际开考时刻。
- [生成请求](frontend/src/features/jobs)在本机保留请求和任务编号。[试卷草稿](frontend/src/features/exams/draft.ts)及[笔记备份](frontend/src/features/notes/saveQueue.ts)使用当前标签页的会话存储。问答记录保存在本浏览器，按账号和课程分开。普通问答的未发内容按课程保留在内存，刷新后清除。正式笔记和作答结果由后端持久化。
- FastAPI 负责学习区普通问答、图片问答和图解。Next.js [服务端适配](frontend/src/server)保留旧同源入口，独立课堂制作仍由 Next.js 执行，制作进度和所有权由 FastAPI 管理。

## 费用与权限核对

| 操作 | 这版的默认规则 |
| --- | --- |
| 注册、上传获批、反馈被采纳 | 新会员验证完成赠 5，后两项各奖励 1，重复处理不重复赠送 |
| 选课 | 每门 100，每学期最多 4 门，实际以选课配置为准 |
| 资料、历年真题 | 每份分别为 50 和 150。文件访问和试卷作答是两种权限 |
| 知识摘要、知识大纲 | 每种内容各 300，分别解锁 |
| 闪卡、练习题、模拟卷 | 每次 100，成功结果与账本一起确认 |
| 交卷 | 每份 50，按交卷编号恢复结果 |
| 文字或图片提问、单独请求图解 | 每次 20，文字回答内自带的示意图不额外扣费 |
| 从资料生成互动课堂 | 预扣 300，任务失败退还 |
| 积分充值 | 1,000 / 3,000 / 7,000 积分分别对应 AUD 9.90 / 24.90 / 49.90 |

价格变更需同时核对 [积分服务](backend/app/services/credit_service.py)、[课程内容](backend/app/services/course_content_service.py)、[充值套餐](backend/app/services/checkout.py)、[运行配置](backend/app/core/config.py)、前端提示和 [SQL](backend/migrations) 实际调用。历史说明保存在 [docs/history](docs/history)，以当前代码、数据库及验证结果为准。
