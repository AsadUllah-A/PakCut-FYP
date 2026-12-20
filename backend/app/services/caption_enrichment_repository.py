from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any


class DuplicateCaptionEnrichmentJobError(RuntimeError):
    """Raised when an active enrichment job already exists for a video."""


class CaptionEnrichmentRepository:
    def __init__(self, client: Any) -> None:
        self.client = client

    def find_active(self, video_id: str, user_id: str) -> dict[str, Any] | None:
        response = (
            self.client.table("caption_enrichment_jobs")
            .select("*")
            .eq("video_id", video_id)
            .eq("user_id", user_id)
            .in_("status", ["queued", "processing"])
            .limit(1)
            .execute()
        )
        return response.data[0] if response.data else None

    def latest(self, video_id: str, user_id: str) -> dict[str, Any] | None:
        response = (
            self.client.table("caption_enrichment_jobs")
            .select("*")
            .eq("video_id", video_id)
            .eq("user_id", user_id)
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        return response.data[0] if response.data else None

    def create(self, **values: Any) -> dict[str, Any]:
        try:
            response = self.client.table("caption_enrichment_jobs").insert(values).execute()
        except Exception as exc:
            if (
                "caption_enrichment_jobs_active_video_idx" in str(exc)
                or "duplicate key" in str(exc).lower()
            ):
                raise DuplicateCaptionEnrichmentJobError from exc
            raise
        if not response.data:
            raise RuntimeError("Caption enrichment job was not persisted")
        return response.data[0]

    def claim_next(self, worker_id: str, lease_seconds: int) -> dict[str, Any] | None:
        response = self.client.rpc(
            "claim_next_caption_enrichment_job",
            {"p_worker_id": worker_id, "p_lease_seconds": lease_seconds},
        ).execute()
        data = response.data
        if not data:
            return None
        if isinstance(data, dict):
            return data
        if isinstance(data, list) and isinstance(data[0], dict):
            return data[0]
        raise RuntimeError(
            "claim_next_caption_enrichment_job returned an unexpected response shape"
        )

    def renew_lease(
        self, job_id: str, worker_id: str, lease_seconds: int
    ) -> None:
        now = datetime.now(timezone.utc)
        response = (
            self.client.table("caption_enrichment_jobs")
            .update(
                {
                    "lease_expires_at": (now + timedelta(seconds=lease_seconds)).isoformat(),
                    "updated_at": now.isoformat(),
                }
            )
            .eq("id", job_id)
            .eq("worker_id", worker_id)
            .eq("status", "processing")
            .select("id")
            .execute()
        )
        if not response.data:
            raise RuntimeError("Caption enrichment worker lease is no longer owned")

    def apply_results(
        self, job_id: str, worker_id: str, results: list[dict[str, Any]]
    ) -> None:
        self.client.rpc(
            "apply_caption_enrichment_results",
            {
                "p_job_id": job_id,
                "p_worker_id": worker_id,
                "p_results": results,
            },
        ).execute()

    def fail(self, job_id: str, worker_id: str, message: str) -> None:
        self.client.rpc(
            "fail_caption_enrichment_job",
            {
                "p_job_id": job_id,
                "p_worker_id": worker_id,
                "p_error_message": message[:1000],
            },
        ).execute()
