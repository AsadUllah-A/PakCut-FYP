import unittest
from datetime import datetime, timezone

from app.api.routes.caption import _response


class CaptionApiTests(unittest.TestCase):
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
