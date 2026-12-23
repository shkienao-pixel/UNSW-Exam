"""Interactive lesson content. Queue ownership and charging live in job_service."""

import asyncio
import json
import logging
import re
from datetime import datetime

from supabase import Client

from app.core.config import get_settings
from app.services import job_service
from app.services.artifact_service import download_artifact_bytes
from app.services.bilingual import answer_rule, pair, split_pair
from app.services.course_files import list_artifacts_by_ids
from app.services.llm_key_service import get_api_key
from app.services.text_extractor import extract_text

settings = get_settings()

logger = logging.getLogger(__name__)


def lesson_status(job: dict) -> dict:
    payload = job.get("request_payload") or {}
    state = {"pending": "queued", "processing": "running", "done": "succeeded", "failed": "failed"}[
        job["status"]
    ]
    progress = (
        int(payload.get("progress", 0))
        if state == "running"
        else (100 if state == "succeeded" else 0)
    )
    steps = {
        0: "等待开始…",
        5: "提取 PDF 内容…",
        25: "AI 生成课堂场景中…",
        80: "保存到数据库…",
        100: "生成完成",
    }
    return {
        "job_id": job["id"],
        "status": state,
        "progress": progress,
        "message": "生成失败" if state == "failed" else steps.get(progress, "生成中…"),
        "classroom_id": payload.get("classroom_id"),
        "error": job.get("error_msg") if state == "failed" else None,
        "created_at": datetime.fromisoformat(job["created_at"].replace("Z", "+00:00")).timestamp(),
    }


def _fetch_text(db: Client, user_id: str, course_id: str, artifact_ids: list[int]) -> str:
    arts = list_artifacts_by_ids(db, user_id, course_id, artifact_ids)
    logger.info(
        "classroom _fetch_text: requested=%s found=%s", artifact_ids, [a["id"] for a in arts]
    )
    arts = [a for a in arts if a.get("status") == "approved" and a.get("file_type") == "pdf"]
    logger.info("classroom _fetch_text: approved=%s", [a["id"] for a in arts])
    parts: list[str] = []
    for art in arts:
        file_type = art.get("file_type", "pdf")
        storage_path = art.get("storage_path")
        if storage_path:
            try:
                raw = download_artifact_bytes(db, storage_path)
                text = extract_text(file_type, raw, art["file_name"])
                logger.info("classroom extract: id=%s text_len=%s", art["id"], len(text))
                parts.append(text)
            except Exception as e:
                logger.warning("classroom extract_text failed id=%s: %s", art["id"], e)
        else:
            logger.warning("classroom extract: id=%s has no storage_path", art["id"])
    result = "\n\n".join(parts)[:40000]
    logger.info("classroom _fetch_text total chars=%s", len(result))
    return result


# ── LLM 调用 ──────────────────────────────────────────────────────────────────

_SYSTEM_PROMPT = (
    """\
你是一位经验丰富的大学讲师，擅长将复杂课程内容转化为结构清晰、深入详细的互动课堂。
根据用户提供的课程材料，生成一个 JSON 格式的互动课堂。

【严格要求】
- 生成 6-8 个 slide 场景，按知识结构由浅入深排列
- 每个 slide 必须包含：
    - heading：该节核心主题（简洁有力）
    - subheading：背景或范围说明（1 句）
    - bullets：4-6 个要点，每个要点本身就是完整的知识陈述（不只是关键词），包含具体数值、公式、定义或结论
    - explanation：2-4 句连贯的段落，深入解释该节内容，阐明原理、举具体例子或说明应用场景
- 生成 2 个 quiz 场景，分散在 slide 之间（第 3 节后和最后）
- 每个 quiz 包含 4-5 道单选题，题目考察理解和应用（不只是记忆），每题有详细 analysis 解析
- 标题和要点使用中文，保留英文术语。测验的题目和选项使用英文，answer 数组只含选项字母。\n- """
    + answer_rule("every slide explanation and every quiz analysis")
    + """
- 严格输出 JSON，不要任何 markdown 代码块或额外文字

输出格式：
{
  "title": "课程主题名称",
  "scenes": [
    {
      "id": "s1",
      "type": "slide",
      "title": "场景标题",
      "order": 1,
      "content": {
        "heading": "该节核心主题",
        "subheading": "背景或范围说明",
        "bullets": [
          "要点1：包含完整知识陈述和关键细节",
          "要点2：包含具体数值、定义或推导结论",
          "要点3：说明与其他概念的关联或对比"
        ],
        "explanation": "详细解释本节内容的段落，2-4句，阐明原理并举具体例子。"
      }
    },
    {
      "id": "s2",
      "type": "quiz",
      "title": "阶段测验",
      "order": 2,
      "content": {
        "questions": [
          {
            "id": "q1",
            "type": "single",
            "question": "考察理解或应用的题目（不只是定义背诵）",
            "options": [
              {"label": "选项A的完整表述", "value": "A"},
              {"label": "选项B的完整表述", "value": "B"},
              {"label": "选项C的完整表述", "value": "C"},
              {"label": "选项D的完整表述", "value": "D"}
            ],
            "answer": ["A"],
            "analysis": "【English】Explain why A is correct. 【中文】说明为什么 A 正确，其他选项为何错误。"
          }
        ]
      }
    }
  ]
}
"""
)


def _extract_json(text: str) -> dict:
    """从 LLM 输出中提取 JSON。"""
    # 去掉 markdown 代码块
    text = re.sub(r"```(?:json)?\s*", "", text)
    text = text.replace("```", "").strip()
    # 找第一个 { … } 块
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1:
        raise ValueError("No JSON found in response")
    return json.loads(text[start : end + 1])


def _call_gemini(content: str, gemini_key: str) -> dict:
    from google import genai
    from google.genai import types as gtypes

    client = genai.Client(api_key=gemini_key)
    user_msg = f"以下是课程材料，请据此生成互动课堂：\n\n{content}"
    response = client.models.generate_content(
        model=settings.classroom_gemini_model,
        config=gtypes.GenerateContentConfig(
            system_instruction=_SYSTEM_PROMPT,
            temperature=0.5,
            max_output_tokens=16000,
        ),
        contents=user_msg,
    )
    return _extract_json(response.text)


def _call_openai(content: str, openai_key: str) -> dict:
    import openai

    client = openai.OpenAI(api_key=openai_key)
    resp = client.chat.completions.create(
        model=settings.classroom_openai_model,
        messages=[
            {"role": "system", "content": _SYSTEM_PROMPT},
            {"role": "user", "content": f"以下是课程材料，请据此生成互动课堂：\n\n{content}"},
        ],
        temperature=0.4,
        max_tokens=8192,
    )
    return _extract_json(resp.choices[0].message.content or "")


def _checked_lesson(model, raw: dict, content: str) -> dict:
    """Keep the classroom player's schema while checking the same questions as standalone sets."""
    from app.services.lesson_schema import Lesson, Option
    from app.services.study_quality import finalize, review

    lesson = Lesson.model_validate(raw)
    quiz = []
    items = []
    for scene in lesson.scenes:
        if scene.type == "slide":
            scene.content.explanation = pair(*split_pair(scene.content.explanation))
            continue
        for question in scene.content.questions:
            if len(question.answer) != 1 or len(question.options) != 4:
                raise ValueError("Expected a single-answer classroom question")
            labels = [o.label for o in question.options]
            position = [o.value for o in question.options].index(question.answer[0])
            quiz.append(question)
            items.append(
                {
                    "question": question.question,
                    "options": labels,
                    "answer": "ABCD"[position],
                    "explanation": question.analysis,
                }
            )
    if not quiz:
        raise ValueError("No classroom exercises")
    verified = review(
        model,
        "Self-contained English checkpoint MCQs on the lesson with bilingual explanations.",
        content,
        items,
    )
    for slot, row in zip(quiz, finalize(verified, len(items), evidence=content), strict=True):
        slot.question = row["question"]
        slot.options = [
            Option(label=label, value=letter)
            for label, letter in zip(row["options"], "ABCD", strict=True)
        ]
        slot.answer = [row["answer"]]
        slot.analysis = row["explanation"]
    return lesson.model_dump()


def _generate_with_llm(db: Client, content: str) -> dict:
    """Use the deployment's selected study connection."""
    from app.services.study_models import study_model, uses_deepseek

    if uses_deepseek():
        from app.services.study_quality import ITEM_RULES

        model = study_model(db)
        raw = _extract_json(
            model.complete(
                messages=[
                    {
                        "role": "system",
                        "content": _SYSTEM_PROMPT + "\nFor quiz scenes only:\n" + ITEM_RULES,
                    },
                    {
                        "role": "user",
                        "content": f"以下是课程材料，请据此生成互动课堂：\n\n{content}",
                    },
                ],
                temperature=0.4,
                max_tokens=24000,
                thinking=True,
                timeout=240,
            )
        )

        return _checked_lesson(model, raw, content)

    # 尝试 Gemini
    try:
        gemini_key = get_api_key("gemini", db) or settings.gemini_api_key
        if gemini_key:
            return _call_gemini(content, gemini_key)
    except Exception as e:
        logger.warning("Gemini classroom generation failed (%s), trying OpenAI", type(e).__name__)

    # Fallback: OpenAI
    openai_key = get_api_key("openai", db) or settings.openai_api_key
    if not openai_key:
        raise RuntimeError("没有可用的 AI 密钥（Gemini / OpenAI）")
    return _call_openai(content, openai_key)


async def compose_lesson(db: Client, job: dict) -> dict:
    """Validate output before a single transaction writes the lesson and completes the job."""
    from app.services.lesson_schema import Lesson

    await asyncio.to_thread(job_service.set_progress, db, job, 5)
    text = await asyncio.to_thread(
        _fetch_text, db, job["user_id"], job["course_id"], job["request_payload"]["artifact_ids"]
    )
    if not text.strip():
        raise ValueError("No readable PDF text")
    await asyncio.to_thread(job_service.set_progress, db, job, 25)
    data = await asyncio.to_thread(_generate_with_llm, db, text)
    lesson = Lesson.model_validate(data)
    await asyncio.to_thread(job_service.set_progress, db, job, 80)
    return lesson.model_dump(exclude_none=True)


def get_classroom(db: Client, classroom_id: str, user_id: str) -> dict | None:
    res = (
        db.table("classrooms")
        .select("*")
        .eq("id", classroom_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    )
    return res.data[0] if res.data else None


def list_classrooms(db: Client, user_id: str, course_id: str, limit: int = 10) -> list[dict]:
    res = (
        db.table("classrooms")
        .select("id, title, created_at, artifact_ids")
        .eq("user_id", user_id)
        .eq("course_id", course_id)
        .order("created_at", desc=True)
        .limit(limit)
        .execute()
    )
    return res.data
