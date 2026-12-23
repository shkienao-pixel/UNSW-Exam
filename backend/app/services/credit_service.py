"""Credit prices and journal operations. Requires migration 038."""

from __future__ import annotations

import logging
from contextlib import contextmanager
from typing import Any, Generator

from supabase import Client

from app.core.exceptions import AppError, InsufficientCreditsError

logger = logging.getLogger(__name__)

COSTS: dict[str, int] = {
    "gen_flashcards": 100,
    "gen_quiz": 100,
    # 考试计划解锁（一次性）
    "gen_plan": 200,
    # Gemini 3.1 Pro 直接生成，单次 20 积分
    "gen_ask": 20,
    # 单文件深度解析（解锁 + 考点提取）
    "unlock_upload": 50,
    "enroll_course": 100,
    # 真题解锁（一次性，永久访问）
    "exam_past_unlock": 150,
    # 模拟题生成
    "gen_exam_mock": 100,
    # 互动课堂生成
    "gen_classroom": 300,
    # AI 改卷（提交整份试卷）
    "exam_submit": 50,
}


def get_balance(db: Client, user_id: str) -> int:
    rows = db.table("user_credits").select("balance").eq("user_id", user_id).limit(1).execute().data
    return int(rows[0]["balance"]) if rows else 0


def receipt(db: Client, operation: str, params: dict) -> dict[str, Any]:
    """Never retry an uncertain write as a second, unguarded balance update."""
    try:
        result = db.rpc(operation, params).execute().data
    except Exception as exc:
        logger.exception("Credit transaction %s failed", operation)
        raise AppError("积分操作未确认，请查看账户明细。", 503) from exc
    if not isinstance(result, dict) or "ok" not in result:
        raise AppError("积分操作未确认，请查看账户明细。", 503)
    if result.get("code") == "insufficient":
        raise InsufficientCreditsError(int(result["balance"]), int(result["required"]))
    return result


def change(
    db: Client,
    user_id: str,
    delta: int,
    type_: str,
    ref_id: str | None = None,
    note: str | None = None,
    *,
    once: bool = False,
    clamp: bool = False,
) -> dict[str, Any]:
    result = receipt(
        db,
        "apply_credit_change",
        {
            "p_user_id": user_id,
            "p_delta": delta,
            "p_type": type_,
            "p_ref_id": str(ref_id) if ref_id is not None else None,
            "p_note": note,
            "p_once": once,
            "p_clamp": clamp,
        },
    )
    if not result["ok"] or not result.get("transaction"):
        raise AppError("积分更新失败，请查看账户明细。", 503)
    return result


def earn(
    db: Client,
    user_id: str,
    amount: int,
    type_: str,
    ref_id: str | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    if amount < 0:
        raise ValueError("Expected non-negative credit")
    once = type_ == "welcome_bonus" or (
        ref_id is not None and type_ in {"artifact_approved", "feedback_adopted", "purchase"}
    )
    return change(db, user_id, amount, type_, ref_id, note, once=once)["transaction"]


def spend(
    db: Client,
    user_id: str,
    amount: int,
    type_: str,
    ref_id: str | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    if amount < 0:
        raise ValueError("Expected non-negative debit")
    return change(db, user_id, -amount, type_, ref_id, note)["transaction"]


def admin_grant(db: Client, user_id: str, amount: int, note: str | None = None) -> dict[str, Any]:
    return change(db, user_id, amount, "admin_grant", note=note, clamp=True)["transaction"]


def list_transactions(db: Client, user_id: str, limit: int = 30) -> list[dict]:
    return (
        db.table("credit_transactions")
        .select("*")
        .eq("user_id", user_id)
        .order("created_at", desc=True)
        .limit(limit)
        .execute()
        .data
        or []
    )


@contextmanager
def credit_guard(
    db: Client, user_id: str, type_: str, ref_id: str | None = None
) -> Generator[None, None, None]:
    """Charge a synchronous operation and compensate if execution fails."""
    cost = COSTS[type_]
    spend(db, user_id, cost, type_, ref_id)
    try:
        yield
    except Exception:
        try:
            earn(db, user_id, cost, "refund", ref_id, note=f"{type_} 失败退款")
        except Exception:
            logger.exception("Credit refund failed for %s/%s", user_id, type_)
        raise
