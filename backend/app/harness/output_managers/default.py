"""Commit a queue result atomically, or charge for a completed synchronous answer."""

from supabase import Client

from app.harness.types import GenerationMode, GenerationRequest, GenerationResult
from app.services import credit_service, job_service


class DefaultOutputManager:
    def __init__(self, mode: GenerationMode = "sync") -> None:
        self.mode = mode

    def persist(
        self, db: Client, request: GenerationRequest, result: GenerationResult
    ) -> GenerationResult:
        if self.mode == "sync":
            if (
                request.job_type != "ask"
                or not result.content.strip()
                or result.model_used == "none"
            ):
                raise ValueError("No answer to deliver")
            credit_service.spend(db, request.user_id, credit_service.COSTS["gen_ask"], "gen_ask")
            return result
        if not request.job_id or not request.claim_id:
            raise ValueError("A current claim is required to publish results")
        payload = {**result.extra, "model_used": result.model_used, "content": result.content}
        receipt = job_service.complete_job(
            db, request.job_id, request.claim_id, request.user_id, request.job_type, payload
        )
        result.output_id = receipt.get("output_id")
        return result
