from __future__ import annotations

import logging
import os
import signal
import socket
import threading
from pathlib import Path
from tempfile import TemporaryDirectory

from app.core.config import get_settings
from app.core.caption_options import SpeakingLanguage
from app.services.caption_repository import CaptionJobRepository
from app.services.caption_service import (
    CaptionCancelledError,
    CaptionProcessingError,
    FineTunedRomanWhisperTranscriber,
    probe_duration,
    transcribe_video,
)
from app.services.r2_service import download_object_to_file
from app.supabase import supabase

logger = logging.getLogger(__name__)


def _worker_id() -> str:
    return f"{socket.gethostname()}-{os.getpid()}"


def configure_logging() -> None:
    level_name = os.getenv("LOG_LEVEL", "INFO").upper()
    level = getattr(logging, level_name, logging.INFO)
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )


def process_job(job: dict, repository: CaptionJobRepository) -> None:
    settings = get_settings()
    try:
        storage_path = repository.video_storage_path(job["video_id"])

        repository.update_progress(
            job["id"],
            job["worker_id"],
            1,
            settings.caption_worker_lease_seconds,
        )

        def check_cancelled() -> bool:
            status = repository.get_job_status(job["id"])
            return status == "cancelled"

        with TemporaryDirectory(prefix="pakcut-caption-job-") as temp_dir:
            video_path = Path(temp_dir) / f"input{Path(storage_path).suffix}"
            download_object_to_file(storage_path, video_path)

            if check_cancelled():
                logger.info("Job %s cancelled during video download.", job["id"])
                return

            duration = probe_duration(video_path, settings.ffprobe_binary)
            repository.update_progress(
                job["id"],
                job["worker_id"],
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
                        "Updating progress job_id=%s progress=%d%%",
                        job["id"],
                        calculated_percent,
                    )
                    repository.update_progress(
                        job["id"],
                        job["worker_id"],
                        calculated_percent,
                        settings.caption_worker_lease_seconds,
                    )

            transcriber = FineTunedRomanWhisperTranscriber(
                model_path=job.get("model_name") or settings.caption_model_name,
                device=job.get("device") or getattr(settings, "caption_device", "cuda"),
                compute_type=job.get("compute_type") or getattr(settings, "caption_compute_type", "float16"),
            )

            speaking_language = job.get(
                "speaking_language", SpeakingLanguage.URDU.value
            )
            raw_segments = transcribe_video(
                video_path,
                transcriber,
                method=job.get("method", "direct"),
                speaking_language=speaking_language,
                ffmpeg_binary=settings.ffmpeg_binary,
                duration=duration,
                on_progress=handle_progress,
                check_cancelled=check_cancelled,
            )

        if check_cancelled():
            logger.info("Job %s was cancelled, skipping completion.", job["id"])
            return

        repository.complete(
            job["id"],
            job["worker_id"],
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
    except Exception as exc:
        try:
            current_status = repository.get_job_status(job["id"])
        except Exception:
            logger.exception(
                "Could not read caption job status while handling job error job_id=%s",
                job["id"],
            )
            current_status = None

        if current_status == "cancelled" or isinstance(exc, CaptionCancelledError):
            logger.info("Job %s stopped due to cancellation.", job["id"])
            return

        if isinstance(exc, CaptionProcessingError):
            logger.warning("Caption job processing error: %s", exc, exc_info=exc)
            error_msg = str(exc)
        else:
            logger.exception("Caption job failed unexpectedly job_id=%s", job["id"])
            error_msg = "Failed to generate caption. Please try again."

        repository.retry_or_fail(
            job["id"],
            job["worker_id"],
            error_msg,
            settings.caption_retry_delay_seconds,
        )


def run_worker(stop_event: threading.Event | None = None) -> None:
    settings = get_settings()
    stop_event = stop_event or threading.Event()
    repository = CaptionJobRepository(supabase)
    worker_id = _worker_id()
    logger.info("Caption worker started worker_id=%s", worker_id)
    while not stop_event.is_set():
        try:
            job = repository.claim_next(worker_id, settings.caption_worker_lease_seconds)
        except Exception:
            logger.exception("Caption worker failed to claim a job worker_id=%s", worker_id)
            stop_event.wait(settings.caption_worker_poll_seconds)
            continue
        if job:
            logger.info("Caption job claimed job_id=%s worker_id=%s", job["id"], worker_id)
            try:
                process_job(job, repository)
            except Exception:
                logger.exception(
                    "Caption worker job execution failed job_id=%s worker_id=%s",
                    job["id"],
                    worker_id,
                )
                stop_event.wait(settings.caption_worker_poll_seconds)
            continue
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