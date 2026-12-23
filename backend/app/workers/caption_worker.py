from __future__ import annotations

import logging
import os
import signal
import socket
import threading
from pathlib import Path
from tempfile import TemporaryDirectory

from supabase import Client

from app.core.config import get_settings
from app.core.caption_options import CaptionLanguage, SpeakingLanguage
from app.core.media_lock import media_work_lock
from app.services.caption_repository import CaptionJobRepository
from app.services.caption_enrichment import (
    CaptionEnrichmentInput,
    enrich_captions,
)
from app.services.caption_enrichment_repository import CaptionEnrichmentRepository
from app.services.caption_service import (
    CaptionCancelledError,
    CaptionProcessingError,
    DeepgramTranscriber,
    probe_duration,
    transcribe_video,
)
from app.services.r2_service import download_object_to_file
from app.supabase import supabase

logger = logging.getLogger(__name__)

MEDIA_LOCK_HANDOFF_SECONDS = 0.2


def _worker_id() -> str:
    return f"{socket.gethostname()}-{os.getpid()}"


def configure_logging() -> None:
    level_name = os.getenv("LOG_LEVEL", "INFO").upper()
    level = getattr(logging, level_name, logging.INFO)
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )


def _lease_heartbeat_interval(lease_seconds: int) -> float:
    return max(1.0, min(lease_seconds / 3.0, 30.0))


def _run_lease_heartbeat(
    repository: CaptionJobRepository,
    job_id: str,
    worker_id: str,
    lease_seconds: int,
    stop_event: threading.Event,
) -> None:
    interval = _lease_heartbeat_interval(lease_seconds)
    while not stop_event.wait(interval):
        try:
            repository.update_progress(job_id, worker_id, 0, lease_seconds)
        except Exception:
            logger.exception(
                "Caption worker lease heartbeat failed job_id=%s worker_id=%s",
                job_id,
                worker_id,
            )


def _run_enrichment_lease_heartbeat(
    repository: CaptionEnrichmentRepository,
    job_id: str,
    worker_id: str,
    lease_seconds: int,
    stop_event: threading.Event,
) -> None:
    interval = _lease_heartbeat_interval(lease_seconds)
    while not stop_event.wait(interval):
        try:
            repository.renew_lease(job_id, worker_id, lease_seconds)
        except Exception:
            logger.exception(
                "Caption enrichment lease heartbeat failed job_id=%s worker_id=%s",
                job_id,
                worker_id,
            )


def process_enrichment_job(
    job: dict,
    repository: CaptionEnrichmentRepository,
) -> None:
    job_id = job["id"]
    worker_id = job["worker_id"]
    settings = get_settings()
    heartbeat_stop = threading.Event()
    heartbeat_thread = threading.Thread(
        target=_run_enrichment_lease_heartbeat,
        args=(
            repository,
            job_id,
            worker_id,
            settings.caption_worker_lease_seconds,
            heartbeat_stop,
        ),
        name=f"caption-enrichment-lease-{job_id}",
        daemon=True,
    )
    heartbeat_thread.start()
    try:
        raw_captions = job.get("captions")
        if not isinstance(raw_captions, list):
            raise ValueError("Caption enrichment job has invalid caption input")
        captions = [
            CaptionEnrichmentInput(
                id=str(item["id"]),
                text=str(item["text"]),
            )
            for item in raw_captions
            if isinstance(item, dict)
            and isinstance(item.get("id"), str)
            and isinstance(item.get("text"), str)
            and item.get("text", "").strip()
        ]
        if len(captions) != len(raw_captions):
            raise ValueError("Caption enrichment job contains invalid captions")
        results = enrich_captions(captions)
        repository.apply_results(
            job_id,
            worker_id,
            [
                {
                    "id": item.id,
                    "source_text": item.source_text,
                    "roman_text": item.roman_text,
                    "urdu_text": item.urdu_text,
                    "emphasis": item.emphasis,
                }
                for item in results
            ],
        )
        logger.info(
            "Caption enrichment completed job_id=%s captions=%d",
            job_id,
            len(results),
        )
    except Exception:
        logger.exception("Caption enrichment failed job_id=%s", job_id)
        repository.fail(
            job_id,
            worker_id,
            "Caption enrichment failed. Please retry.",
        )
    finally:
        heartbeat_stop.set()
        heartbeat_thread.join(timeout=2)


def process_job(job: dict, repository: CaptionJobRepository) -> None:
    settings = get_settings()
    job_id = job["id"]
    worker_id = job["worker_id"]
    logger.info(
        "Caption job processing started job_id=%s worker_id=%s status=%s "
        "attempts=%s progress=%s",
        job_id,
        worker_id,
        job.get("status"),
        job.get("attempts"),
        job.get("progress"),
    )
    heartbeat_stop = threading.Event()
    heartbeat_thread: threading.Thread | None = None
    try:
        storage_path = repository.video_storage_path(job["video_id"])

        logger.info("Caption job progress transition job_id=%s progress=1", job_id)
        repository.update_progress(
            job_id,
            worker_id,
            1,
            settings.caption_worker_lease_seconds,
        )
        heartbeat_thread = threading.Thread(
            target=_run_lease_heartbeat,
            args=(
                repository,
                job_id,
                worker_id,
                settings.caption_worker_lease_seconds,
                heartbeat_stop,
            ),
            name=f"caption-lease-{job_id}",
            daemon=True,
        )
        heartbeat_thread.start()

        def check_cancelled() -> bool:
            status = repository.get_job_status(job["id"])
            return status == "cancelled"

        with TemporaryDirectory(prefix="pakcut-caption-job-") as temp_dir:
            video_path = Path(temp_dir) / f"input{Path(storage_path).suffix}"
            download_object_to_file(storage_path, video_path)

            if check_cancelled():
                logger.info("Caption job cancelled job_id=%s phase=download", job_id)
                return

            duration = probe_duration(video_path, settings.ffprobe_binary)
            logger.info(
                "Caption job media prepared job_id=%s duration_seconds=%.2f",
                job_id,
                duration,
            )
            logger.info("Caption job progress transition job_id=%s progress=5", job_id)
            repository.update_progress(
                job_id,
                worker_id,
                5,
                settings.caption_worker_lease_seconds,
            )

            if duration > settings.caption_max_duration_seconds:
                raise CaptionProcessingError("Video exceeds the caption duration limit")

            last_reported_progress = 5

            def handle_progress(fraction: float) -> None:
                nonlocal last_reported_progress
                if check_cancelled():
                    raise RuntimeError("Job cancelled by user")

                calculated_percent = 5 + int(max(0.0, min(1.0, fraction)) * 93)

                if calculated_percent > last_reported_progress and calculated_percent < 100:
                    last_reported_progress = calculated_percent
                    logger.info(
                        "Caption job progress transition job_id=%s progress=%d",
                        job_id,
                        calculated_percent,
                    )
                    repository.update_progress(
                        job_id,
                        worker_id,
                        calculated_percent,
                        settings.caption_worker_lease_seconds,
                    )

            transcriber = DeepgramTranscriber(
                api_key=settings.deepgram_api_key,
                model=settings.deepgram_model,
            )

            speaking_language = job.get(
                "speaking_language", SpeakingLanguage.URDU.value
            )
            caption_language = job.get("caption_language")
            if (
                caption_language is None
                and job.get("method", "direct") == "direct"
                and speaking_language != SpeakingLanguage.ENGLISH.value
            ):
                # Jobs without a stored caption language: "direct" captions of Urdu
                # speech are Urdu captions.
                caption_language = CaptionLanguage.URDU.value
            raw_segments = transcribe_video(
                video_path,
                transcriber,
                method=job.get("method", "direct"),
                speaking_language=speaking_language,
                caption_language=caption_language,
                ffmpeg_binary=settings.ffmpeg_binary,
                duration=duration,
                on_progress=handle_progress,
                check_cancelled=check_cancelled,
            )

        if check_cancelled():
            logger.info("Caption job cancelled job_id=%s phase=completion", job_id)
            return

        logger.info("Caption job completion started job_id=%s", job_id)
        repository.complete(
            job_id,
            worker_id,
            [
                {
                    "start": round(item.start, 2),
                    "end": round(item.end, 2),
                    "text": item.text,
                    "words": [
                        {
                            "word": word.word,
                            "start": round(word.start, 2),
                            "end": round(word.end, 2),
                        }
                        for word in getattr(item, "words", []) or []
                    ],
                }
                for item in raw_segments
            ],
        )
        logger.info("Caption job completed job_id=%s progress=100", job_id)
    except Exception as exc:
        try:
            current_status = repository.get_job_status(job_id)
        except Exception:
            logger.exception(
                "Could not read caption job status while handling job error job_id=%s",
                job_id,
            )
            current_status = None

        if current_status == "cancelled" or isinstance(exc, CaptionCancelledError):
            logger.info("Caption job cancelled job_id=%s", job_id)
            return

        if isinstance(exc, CaptionProcessingError):
            logger.warning(
                "Caption job processing exception job_id=%s error=%s",
                job_id,
                exc,
                exc_info=exc,
            )
            error_msg = str(exc)
        else:
            logger.exception("Caption job failed unexpectedly job_id=%s", job_id)
            error_msg = "Failed to generate caption. Please try again."

        logger.info(
            "Caption job failure transition job_id=%s status=retry_or_fail",
            job_id,
        )
        repository.retry_or_fail(
            job_id,
            worker_id,
            error_msg,
            settings.caption_retry_delay_seconds,
        )
    finally:
        heartbeat_stop.set()
        if heartbeat_thread:
            heartbeat_thread.join(timeout=2)


def _run_next_caption_job(
    repository: CaptionJobRepository,
    worker_id: str,
    lease_seconds: int,
) -> bool:
    """Claim and process one caption job. Returns False when there was nothing to do.

    The media lock is held from claim to completion. While a video export holds it,
    no job is claimed, so the job stays queued instead of waiting on a running lease.
    """
    if not media_work_lock.acquire(blocking=False):
        logger.debug("Caption job claim skipped: a video export is running")
        return False
    try:
        job = repository.claim_next(worker_id, lease_seconds)
        if not job:
            return False
        logger.info(
            "Caption job claim result claimed=true job_id=%s worker_id=%s "
            "status=%s attempts=%s progress=%s",
            job.get("id"),
            worker_id,
            job.get("status"),
            job.get("attempts"),
            job.get("progress"),
        )
        process_job(job, repository)
        return True
    finally:
        media_work_lock.release()


def run_worker(
    stop_event: threading.Event | None = None,
    client: Client | None = None,
) -> None:
    settings = get_settings()
    stop_event = stop_event or threading.Event()
    repository = CaptionJobRepository(client or supabase)
    enrichment_repository = CaptionEnrichmentRepository(client or supabase)
    worker_id = _worker_id()
    logger.info(
        "Caption worker started worker_id=%s poll_seconds=%s lease_seconds=%s",
        worker_id,
        settings.caption_worker_poll_seconds,
        settings.caption_worker_lease_seconds,
    )
    while not stop_event.is_set():
        try:
            processed = _run_next_caption_job(
                repository,
                worker_id,
                settings.caption_worker_lease_seconds,
            )
        except Exception:
            logger.exception(
                "Caption worker failed to claim or run a job worker_id=%s",
                worker_id,
            )
            stop_event.wait(settings.caption_worker_poll_seconds)
            continue
        if processed:
            # Give a waiting video export the chance to take the media lock.
            stop_event.wait(MEDIA_LOCK_HANDOFF_SECONDS)
            continue
        try:
            enrichment_job = enrichment_repository.claim_next(
                worker_id,
                settings.caption_worker_lease_seconds,
            )
        except Exception:
            logger.exception(
                "Caption worker failed to claim an enrichment job worker_id=%s",
                worker_id,
            )
            stop_event.wait(settings.caption_worker_poll_seconds)
            continue
        if enrichment_job:
            logger.info(
                "Caption enrichment job claim result claimed=true job_id=%s worker_id=%s",
                enrichment_job.get("id"),
                worker_id,
            )
            try:
                process_enrichment_job(enrichment_job, enrichment_repository)
            except Exception:
                logger.exception(
                    "Caption enrichment job execution failed job_id=%s worker_id=%s",
                    enrichment_job["id"],
                    worker_id,
                )
                stop_event.wait(settings.caption_worker_poll_seconds)
            continue
        logger.debug(
            "Caption job claim result claimed=false worker_id=%s",
            worker_id,
        )
        stop_event.wait(settings.caption_worker_poll_seconds)


def main() -> None:
    configure_logging()
    stop_event = threading.Event()
    signal_count = 0

    def handle_signal(signum: int, _frame: object) -> None:
        nonlocal signal_count
        signal_count += 1
        if signal_count == 1:
            logger.info("Caption worker shutdown requested signal=%s", signum)
            stop_event.set()
            return
        raise KeyboardInterrupt

    signal.signal(signal.SIGINT, handle_signal)
    signal.signal(signal.SIGTERM, handle_signal)
    try:
        run_worker(stop_event)
    except KeyboardInterrupt:
        logger.info("Caption worker stopped")


if __name__ == "__main__":
    main()