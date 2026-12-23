"""Generate checked-in API references from the local ASGI application, offline."""

from __future__ import annotations

import argparse
import json
import os
from collections import defaultdict
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
GROUPS = {
    "system": "运行状态",
    "auth": "账号与会话",
    "courses": "课程",
    "enrollments": "选课",
    "artifacts": "资料",
    "scope-sets": "资料分组",
    "content": "文件文本",
    "course-content": "课程内容",
    "generate": "生成与问答",
    "outputs": "生成记录",
    "exam": "试卷与作答",
    "flashcard-mistakes": "闪卡错题",
    "review": "间隔复习",
    "planner": "考试计划",
    "media": "私有图片",
    "notes": "笔记",
    "classroom": "互动课堂",
    "studio": "课堂制作",
    "feedback": "反馈",
    "credits": "积分与支付",
    "admin": "管理后台",
}


def access(path: str, op: dict) -> str:
    headers = {
        param["name"].lower() for param in op.get("parameters", []) if param["in"] == "header"
    }
    if "x-admin-secret" in headers:
        return "管理密钥"
    if "x-studio-writer" in headers:
        return "登录及写入凭据"
    if op.get("security"):
        return "登录"
    if path == "/credits/webhook":
        return "Stripe 签名"
    if path == "/auth/reset-password":
        return "重置令牌"
    if path == "/auth/refresh":
        return "刷新令牌"
    return "公开入口"


def index(schema: dict) -> str:
    rows = defaultdict(list)
    for path, items in schema["paths"].items():
        for method, op in items.items():
            tag = op["tags"][0]
            line = f"| `{method.upper()}` | `{path}` | {op['summary']} | {access(path, op)} |"
            rows[tag].append(line)
    count = sum(map(len, rows.values()))
    lines = [
        "# Exam Master 接口索引",
        "",
        f"当前 FastAPI 应用有 {len(schema['paths'])} 条路径、{count} 项操作。字段、请求体和响应结构见 [OpenAPI JSON](../openapi.json) 和 [YAML](api.yaml)。",
        "",
        "在 `backend` 目录运行 `python -m scripts.export_api` 可离线更新三个文件。加上 `--check` 只检查是否一致。",
        "",
        "登录接口使用 `Authorization: Bearer <token>`，访客权限受限。管理请求使用 `X-Admin-Secret`。写入课堂制作进度还需要 `X-Studio-Writer`。表格列出身份入口，业务权限和请求校验仍由各处理器执行。",
        "",
        "生成与交卷支持 `Idempotency-Key`。客户端在回执不确定时先查原请求结果，避免重复计费。积分不足返回 HTTP 402，含 `balance` 和 `required`。",
        "",
        "这里列出 FastAPI 的路径。Next.js 的同源转发与课堂制作入口位于 [frontend/src/app/api](../frontend/src/app/api)。",
    ]
    for group in dict.fromkeys([*GROUPS, *rows]):
        if not rows[group]:
            continue
        lines.extend(
            [
                "",
                f"## {GROUPS.get(group, group)}",
                "",
                "| 方法 | 路径 | 操作 | 身份入口 |",
                "| --- | --- | --- | --- |",
                *sorted(rows[group]),
            ]
        )
    return "\n".join(lines) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    # Only the schema is constructed. No ASGI startup, database connection or worker.
    for k, v in {
        "SUPABASE_URL": "http://127.0.0.1:1",
        "SUPABASE_ANON_KEY": "schema-only",
        "SUPABASE_SERVICE_ROLE_KEY": "schema-only",
        "GENERATION_WORKER_ENABLED": "false",
    }.items():
        os.environ[k] = v
    from app.main import app

    spec = app.openapi()
    outputs = {
        ROOT / "openapi.json": json.dumps(spec, ensure_ascii=False, indent=2) + "\n",
        ROOT / "docs/api.yaml": yaml.safe_dump(
            spec, sort_keys=False, allow_unicode=True, width=104
        ),
        ROOT / "docs/api.md": index(spec),
    }
    for file in list(outputs)[:2]:
        assert yaml.safe_load(outputs[file]) == spec
    stale = []
    for path, data in outputs.items():
        if args.check:
            if not path.exists() or path.read_text() != data:
                stale.append(str(path.relative_to(ROOT)))
        else:
            path.write_text(data)
    if stale:
        raise SystemExit("Regenerate the API reference: " + ", ".join(stale))
    print(
        f"{len(spec['paths'])} paths, {sum(map(len, spec['paths'].values()))} operations. API references match."
    )


if __name__ == "__main__":
    main()
