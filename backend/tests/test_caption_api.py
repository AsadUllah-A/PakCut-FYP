import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch

from app.api.routes.caption import _response, get_caption_status


class CaptionApiTests(unittest.IsolatedAsyncioTestCase):
    @patch("app.api.routes.caption.CaptionJobRepository")
    @patch("app.api.routes.caption._owned_video")
    async def test_status_endpoint_returns_failed_for_expired_job(
        self, owned_video, repository_class
    ):
        owned_video.return_value = {"id": "video-1"}
        repository = repository_class.return_value
        repository.latest.return_value = {
            "id": "job-1",
            "video_id": "video-1",
            "status": "processing",
            "method": "direct",
            "model_name": "medium",
            "device": "cpu",
            "compute_type": "int8",
            "attempts": 1,
            "created_at": datetime.now(timezone.utc),
            "updated_at": datetime.now(timezone.utc),
        }
        repository.fail_if_lease_expired.return_value = {
            **repository.latest.return_value,
            "status": "failed",
            "error_message": "worker_lease_expired",
        }
        repository.segments.return_value = []

        response = await get_caption_status(
            "video-1", SimpleNamespace(id="user-1")
        )

        self.assertEqual(response.status, "failed")
        self.assertEqual(response.error, "worker_lease_expired")
        repository.fail_if_lease_expired.assert_called_once_with("job-1", 60)

    def test_response_preserves_worker_lease_failure(self):
        response = _response(
            {
                "id": "job-1",
                "video_id": "video-1",
                "status": "failed",
                "method": "direct",
                "model_name": "medium",
                "device": "cpu",
                "compute_type": "int8",
                "attempts": 1,
                "created_at": datetime.now(timezone.utc),
                "updated_at": datetime.now(timezone.utc),
                "error_message": "worker_lease_expired",
            }
        )

        self.assertEqual(response.status, "failed")
        self.assertEqual(response.error, "worker_lease_expired")

    def test_response_includes_word_timestamps(self):
        response = _response(
            {
                "id": "job-1",
                "video_id": "video-1",
                "status": "completed",
                "method": "transliterate",
                "model_name": "medium",
                "device": "cpu",
                "compute_type": "int8",
                "attempts": 1,
                "created_at": datetime.now(timezone.utc),
                "updated_at": datetime.now(timezone.utc),
            },
            [
                {
                    "start": 0,
                    "end": 2,
                    "text": "ghalat",
                    "words": [{"word": "ghalat", "start": 0.25, "end": 1.25}],
                }
            ],
        )
        self.assertEqual(response.captions[0].words[0].word, "ghalat")
        self.assertEqual(response.captions[0].words[0].start, 0.25)
        self.assertEqual(response.captions[0].words[0].end, 1.25)


if __name__ == "__main__":
    unittest.main()
