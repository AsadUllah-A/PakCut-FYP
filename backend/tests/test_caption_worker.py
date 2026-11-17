import unittest
import threading
import time
from unittest.mock import patch

from app.services.caption_service import CaptionProcessingError, CaptionWord, RawSegment
from app.workers.caption_worker import (
    _lease_heartbeat_interval,
    _run_lease_heartbeat,
    process_job,
)


class FakeRepository:
    def __init__(self):
        self.completed = None
        self.retried = None
        self.progress = []
        self.status = "processing"

    def get_job_status(self, _job_id):
        return self.status

    def video_storage_path(self, _video_id):
        return "users/user/videos/video.mp4"

    def complete(self, job_id, worker_id, segments):
        self.completed = (job_id, worker_id, segments)

    def update_progress(self, job_id, worker_id, progress, lease_seconds=None):
        self.progress.append((job_id, worker_id, progress, lease_seconds))

    def retry_or_fail(self, job_id, worker_id, error_message, retry_delay_seconds):
        self.retried = (job_id, worker_id, error_message, retry_delay_seconds)


class CaptionWorkerTests(unittest.TestCase):
    def test_lease_heartbeat_interval_is_bounded(self):
        self.assertEqual(_lease_heartbeat_interval(3), 1.0)
        self.assertEqual(_lease_heartbeat_interval(2100), 30.0)

    @patch("app.workers.caption_worker._lease_heartbeat_interval", return_value=0.01)
    def test_lease_heartbeat_renews_until_stopped(self, _interval):
        repository = FakeRepository()
        stop_event = threading.Event()
        heartbeat = threading.Thread(
            target=_run_lease_heartbeat,
            args=(repository, "job-1", "worker-1", 30, stop_event),
        )
        heartbeat.start()
        time.sleep(0.03)
        stop_event.set()
        heartbeat.join(timeout=1)

        self.assertFalse(heartbeat.is_alive())
        self.assertGreaterEqual(len(repository.progress), 1)
        self.assertEqual(repository.progress[0], ("job-1", "worker-1", 0, 30))

    @patch("app.workers.caption_worker.transcribe_video")
    @patch("app.workers.caption_worker.probe_duration", return_value=2.0)
    @patch("app.workers.caption_worker.download_object_to_file")
    def test_success_persists_segments_and_cleans_temporary_file(
        self, download, _probe, transcribe
    ):
        transcribe.return_value = [
            RawSegment(
                0.1,
                1.2,
                "Mujhe project",
                (CaptionWord("Mujhe", 0.1, 0.5), CaptionWord("project", 0.6, 1.2)),
            )
        ]
        repository = FakeRepository()

        process_job(
            {
                "id": "job-1",
                "video_id": "video-1",
                "worker_id": "worker-1",
                "method": "direct",
                "model_name": "large-v3",
                "device": "cpu",
                "compute_type": "int8",
            },
            repository,
        )

        self.assertEqual(repository.completed[0:2], ("job-1", "worker-1"))
        self.assertEqual(repository.completed[2][0]["text"], "Mujhe project")
        self.assertEqual(
            repository.completed[2][0]["words"][1],
            {"word": "project", "start": 0.6, "end": 1.2},
        )
        path = download.call_args.args[1]
        self.assertFalse(path.exists())

    @patch("app.workers.caption_worker.transcribe_video", side_effect=CaptionProcessingError("no audio"))
    @patch("app.workers.caption_worker.probe_duration", return_value=2.0)
    @patch("app.workers.caption_worker.download_object_to_file")
    def test_processing_failure_is_sent_to_retry_transition(
        self, _download, _probe, _transcribe
    ):
        repository = FakeRepository()
        process_job(
            {
                "id": "job-1",
                "video_id": "video-1",
                "worker_id": "worker-1",
                "method": "direct",
                "model_name": "large-v3",
                "device": "cpu",
                "compute_type": "int8",
            },
            repository,
        )

        self.assertEqual(repository.retried[0:3], ("job-1", "worker-1", "no audio"))

    @patch("app.workers.caption_worker.transcribe_video")
    @patch("app.workers.caption_worker.probe_duration", return_value=2.0)
    @patch("app.workers.caption_worker.download_object_to_file")
    def test_cancelled_job_is_not_retried_or_completed(
        self, _download, _probe, transcribe
    ):
        repository = FakeRepository()
        repository.status = "cancelled"
        transcribe.side_effect = RuntimeError("should not affect cancelled job")

        process_job(
            {"id": "job-1", "video_id": "video-1", "worker_id": "worker-1"},
            repository,
        )

        self.assertIsNone(repository.completed)
        self.assertIsNone(repository.retried)


if __name__ == "__main__":
    unittest.main()
