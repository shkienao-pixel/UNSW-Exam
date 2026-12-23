"""Generate a validated draft, leaving writes to the output manager."""

from supabase import Client

from app.harness.types import GenerationRequest, GenerationResult, ResolvedContext
from app.services import generate_service


class DefaultExecutor:
    def execute(
        self, db: Client, request: GenerationRequest, context: ResolvedContext
    ) -> GenerationResult:
        if request.job_type == "exam_mock":
            from app.services.exams.mock import draft_mock_questions

            rows = draft_mock_questions(db, request.course_id, request.extra)
            return GenerationResult(
                "", generate_service.model_name(), [], extra={"questions": rows}
            )
        if request.job_type == "quiz":
            return generate_service.draft_quiz(db, request, context)
        if request.job_type == "flashcards":
            return generate_service.draft_flashcards(db, request, context)
        raise ValueError("Unsupported generation type")
