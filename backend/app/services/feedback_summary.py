"""Summarize the pending feedback queue, without exposing member identifiers."""

from __future__ import annotations

import json
from datetime import datetime, timezone

from supabase import Client

from app.core.config import get_settings
from app.core.exceptions import AppError

_AI_SYSTEM_PROMPT = """\
你是一个资深的 AI 产品经理和全栈架构师。请分析以下来自用户的系统反馈列表（JSON 数组，每项含 content 内容和 page_url 来源页面）。

请按以下 Markdown 格式输出总结报告：

## 🔴 紧急 Bug（Crash / 核心逻辑错误）
归纳同类问题，指出可能出错的路由（page_url），并给出后端或前端的排查思路。

## 🟡 体验与数据问题（幻觉 / UI 错位 / 翻译失效）
归纳 RAG 数据未清洗或样式问题，建议改动方向。

## 🟢 新需求与建议
提取用户合理的新增功能请求，注明来源页面。

## 💡 今日行动指南（Action Items）
总结今天开发者最应该优先修改的 3 个代码模块或 Prompt 文件，格式为有序列表。

如果没有发现对应类别的问题，该节写「无」即可。请保持简洁，每节不超过 200 字。\
"""


def summarize(supabase: Client) -> dict:
    settings = get_settings()

    # ── Fetch pending (or recent 24-h) feedback ────────────────────────────────
    rows = (
        supabase.table("user_feedback")
        .select("content, page_url, created_at")
        .eq("status", "pending")
        .order("created_at", desc=True)
        .limit(50)
        .execute()
    ).data or []

    if not rows:
        return {
            "summary": "✅ 当前没有待处理的反馈记录，无需分析。",
            "feedback_count": 0,
            "analyzed_at": datetime.now(timezone.utc).isoformat(),
        }

    # ── Resolve DeepSeek API key (DB priority → env fallback) ─────────────────
    try:
        from app.services.llm_key_service import get_api_key

        ds_key = get_api_key("deepseek", supabase) or settings.deepseek_api_key
    except Exception:
        ds_key = settings.deepseek_api_key

    if not ds_key:
        raise AppError(
            status_code=503,
            detail="DeepSeek API key not configured. Set DEEPSEEK_API_KEY in .env or add it via Admin → API Keys.",
        )

    # ── Call DeepSeek (OpenAI-compatible SDK) ─────────────────────────────────
    from openai import OpenAI

    user_content = json.dumps(
        [
            {"content": r["content"], "page_url": r["page_url"].split("?")[0].split("#")[0]}
            for r in rows
        ],
        ensure_ascii=False,
        indent=2,
    )

    try:
        with OpenAI(
            api_key=ds_key, base_url=settings.deepseek_base_url, timeout=60, max_retries=1
        ) as client:
            resp = client.chat.completions.create(
                model=settings.deepseek_fast_model,
                extra_body={"thinking": {"type": "disabled"}},
                messages=[
                    {"role": "system", "content": _AI_SYSTEM_PROMPT},
                    {
                        "role": "user",
                        "content": f"以下是 {len(rows)} 条待处理用户反馈：\n\n{user_content}",
                    },
                ],
                temperature=0.3,
                max_tokens=2000,
            )

            summary = resp.choices[0].message.content or "（DeepSeek 返回空内容）"

    except Exception as exc:
        raise AppError("反馈分析暂时不可用，请稍后再试。", 502) from exc

    return {
        "summary": summary,
        "feedback_count": len(rows),
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
    }
