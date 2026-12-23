"""Tutoring prompts, context compression and the direct or streamed text model."""

from __future__ import annotations

import logging

from app.core.config import get_settings

logger = logging.getLogger(__name__)

GPT_FILTER_SYSTEM = """\
你是一个严谨的学术资料提取专家。你的唯一任务是判断提供的文本块中，哪些包含了回答用户问题所需的\
核心事实。提取有用的事实，去除排版字符和无关废话，整合成一段高密度的参考上下文。\
如果所有文本块都与问题完全无关，请你直接且仅输出这几个大写字母：'NO_RELEVANT_INFO'。\
绝对不要自己尝试回答。\
"""

# Stage 2 — Gemini 直接作答
GEMINI_ANSWER_SYSTEM = """\
你是一个专为大学生提供备考辅导的顶尖 AI 助教。

规则：
1. 给出专业、清晰、详细的解答，结合大学课程知识。
2. 使用 Markdown 格式（编号步骤、要点列表、## 标题）。
3. 学生在英语环境考试。无论提问语言，回答必须包含完整的英文和简体中文两部分。严格按下列顺序，每个标记单独一行：
【English】
先给可用于考试的英文结论，再给必要的推导和例子。
【中文】
给出同样的完整结论和推导，解释关键步骤并保留重要英文术语。两版的事实、公式、数字、单位和代码保持一致。
4. 数学公式使用 LaTeX（行内 $...$ 或块级 $$...$$）。
5. 不确定时如实说明，不编造。
6. 不添加"参考来源"章节。
"""


_VISUAL_KEYWORDS = [
    # Chinese
    "流程",
    "架构",
    "结构",
    "步骤",
    "拓扑",
    "算法",
    "比较",
    "对比",
    "示意图",
    "数据结构",
    "网络",
    "模型",
    "图示",
    "原理图",
    "管道",
    "层次",
    "关系",
    "框架",
    "系统",
    "组件",
    "神经网络",
    "卷积",
    # English
    "process",
    "flow",
    "workflow",
    "pipeline",
    "architecture",
    "structure",
    "diagram",
    "compare",
    "comparison",
    "difference",
    "steps",
    "procedure",
    "topology",
    "algorithm",
    "data structure",
    "tree",
    "graph",
    "network",
    "model",
    "hierarchy",
    "layer",
    "framework",
    "system",
    "component",
    "relationship",
    "neural network",
    "convolutional",
]

_VISUAL_THRESHOLD = 2


def gpt_filter_chunks(
    query: str,
    chunks: list[dict],
    openai_key: str,
) -> str:
    """Stage 1: GPT-4o 粗检并压缩 RAG chunks，返回高密度参考上下文。

    Args:
        query:      用户问题。
        chunks:     来自 search_chunks() 的原始 chunk 列表。
        openai_key: OpenAI API 密钥。

    Returns:
        清洗后的参考文本（传给 Stage 2），或空字符串（全部不相关/失败）。
    """
    if not chunks:
        return ""

    chunk_text = "\n\n---\n\n".join(
        f"[来源：{c.get('file_name', 'unknown')} — 片段 {c.get('chunk_index', 0) + 1}]\n"
        f"{c['content']}"
        for c in chunks
    )

    user_msg = f"用户问题：\n{query}\n\n===\n需要评估的文档片段：\n\n{chunk_text}"

    try:
        from openai import OpenAI

        client = OpenAI(api_key=openai_key)
        resp = client.chat.completions.create(
            model="gpt-5.4",
            messages=[
                {"role": "system", "content": GPT_FILTER_SYSTEM},
                {"role": "user", "content": user_msg},
            ],
            temperature=0.0,
            max_completion_tokens=4096,
        )
        result = (resp.choices[0].message.content or "").strip()
        if result == "NO_RELEVANT_INFO":
            logger.debug("GPT judge: all chunks irrelevant")
            return ""
        return result
    except Exception as exc:
        logger.warning("GPT filter failed (%s), using raw excerpts", type(exc).__name__)
        return chunk_text  # graceful: pass all chunks through


def _build_history_prefix(history: list[dict]) -> str:
    """将最近对话记录格式化为文本前缀，注入到 user_content 最前面。"""
    if not history:
        return ""
    lines = ["[对话历史（仅供参考，请以最新问题为准）]"]
    for m in history[-10:]:  # 最多取最近 10 条（5轮）
        role_label = "学生" if m.get("role") == "user" else "AI"
        content = str(m.get("content", "")).strip()
        if content:
            lines.append(f"{role_label}：{content[:600]}")  # 截断过长的历史
    lines.append("---")
    return "\n".join(lines) + "\n\n"


def gemini_generate_answer(
    query: str,
    filtered_context: str,
    gemini_key: str,
    history: list[dict] | None = None,
) -> str:
    """Stage 2: Gemini 生成最终回答，内置防幻觉 + 兜底协议。

    Args:
        query:            用户问题。
        filtered_context: Stage 1 清洗后的参考文本。
        gemini_key:       Google Gemini API 密钥。

    Returns:
        Markdown 格式回答，失败时返回空字符串（调用方降级到 GPT）。
    """
    history_prefix = _build_history_prefix(history or [])

    if filtered_context.strip():
        user_content = (
            f"{history_prefix}"
            f"参考资料（来自课程材料）：\n\n{filtered_context}"
            f"\n\n---\n\n学生问题：{query}"
        )
    else:
        user_content = (
            f"{history_prefix}"
            f"学生问题：{query}\n\n"
            "(参考资料：NO_RELEVANT_INFO — 请执行系统指令中的兜底协议)"
        )

    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=gemini_key, http_options={"timeout": 90000})
        try:
            resp = client.models.generate_content(
                model=get_settings().gemini_text_model,
                contents=user_content,
                config=types.GenerateContentConfig(
                    system_instruction=GEMINI_ANSWER_SYSTEM,
                    temperature=0.4,
                    max_output_tokens=8192,
                ),
            )
            return (resp.text or "").strip()
        finally:
            client.close()
    except Exception as exc:
        logger.warning("Gemini text generation failed (%s)", type(exc).__name__)
        return ""


def gemini_generate_answer_stream(
    query: str,
    filtered_context: str,
    gemini_key: str,
    history: list[dict] | None = None,
    course_name: str = "",
):
    """Gemini 流式生成回答，逐块 yield 文本。"""
    history_prefix = _build_history_prefix(history or [])
    course_line = f"【当前课程：{course_name}】\n\n" if course_name.strip() else ""

    if filtered_context.strip():
        user_content = (
            f"{course_line}{history_prefix}"
            f"参考资料：\n\n{filtered_context}\n\n---\n\n学生问题：{query}"
        )
    else:
        user_content = f"{course_line}{history_prefix}学生问题：{query}"

    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=gemini_key, http_options={"timeout": 90000})
        try:
            response = client.models.generate_content_stream(
                model=get_settings().gemini_text_model,
                contents=user_content,
                config=types.GenerateContentConfig(
                    system_instruction=GEMINI_ANSWER_SYSTEM,
                    temperature=0.4,
                    max_output_tokens=8192,
                ),
            )
            for chunk in response:
                text = getattr(chunk, "text", None) or ""
                if text:
                    yield text
        finally:
            client.close()
    except Exception as exc:
        logger.warning("Gemini stream generation failed (%s)", type(exc).__name__)
        raise


def should_generate_image(query: str, answer: str) -> bool:
    """启发式判断：问题/回答是否有强视觉需求（架构图、流程图、神经网络结构等）。

    Returns True 当命中 ≥2 个视觉关键词。
    """
    combined = (query + " " + answer).lower()
    hits = sum(1 for kw in _VISUAL_KEYWORDS if kw in combined)
    return hits >= _VISUAL_THRESHOLD
