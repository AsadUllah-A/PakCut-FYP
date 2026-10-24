import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from app.services.caption_service import (
    CaptionProcessingError,
    CaptionWord,
    FasterWhisperTranscriber,
    RawSegment,
    Urdu2RomanTransliterator,
    extract_audio,
    transcribe_video,
    validate_segments,
)
from app.services.caption_repository import CaptionJobRepository


class FakeTranscriber:
    def __init__(self, segments):
        self.segments = segments

    def transcribe(
        self, audio_path, method, on_segment=None, *, speaking_language="urdu"
    ):
        self.audio_path = audio_path
        self.method = method
        self.speaking_language = speaking_language
        return self.segments


class CaptionServiceTests(unittest.TestCase):
    def test_faster_whisper_requests_and_returns_word_timestamps(self):
        model = unittest.mock.Mock()
        model.transcribe.return_value = (
            [
                SimpleNamespace(
                    start=0.123,
                    end=1.987,
                    text=" Hello world ",
                    words=[
                        SimpleNamespace(word=" Hello ", start=0.123, end=0.6),
                        SimpleNamespace(word=" world ", start=0.61, end=1.987),
                    ],
                )
            ],
            None,
        )
        transcriber = FasterWhisperTranscriber(transliterator=unittest.mock.Mock())
        with patch.object(transcriber, "_get_model", return_value=model):
            result = list(transcriber.transcribe(Path("audio.wav"), "direct"))

        model.transcribe.assert_called_once_with(
            "audio.wav",
            language=None,
            vad_filter=True,
            beam_size=5,
            word_timestamps=True,
        )
        self.assertEqual(
            result[0].words,
            (
                CaptionWord("Hello", 0.123, 0.6),
                CaptionWord("world", 0.61, 1.987),
            ),
        )

    def test_language_is_auto_by_default_for_code_mixed_audio(self):
        model = unittest.mock.Mock()
        model.transcribe.return_value = ([], None)
        transcriber = FasterWhisperTranscriber(transliterator=unittest.mock.Mock())
        with patch.object(transcriber, "_get_model", return_value=model):
            list(transcriber.transcribe(Path("audio.wav"), "transliterate"))

        model.transcribe.assert_called_once_with(
            "audio.wav",
            language=None,
            vad_filter=True,
            beam_size=5,
            word_timestamps=True,
        )

    def test_transliterator_preserves_latin_terms(self):
        result = Urdu2RomanTransliterator().transliterate("پروجیکٹ deadline")
        self.assertIn("deadline", result)
        self.assertTrue(result)

    def test_transliterator_produces_readable_roman_urdu(self):
        transliterator = Urdu2RomanTransliterator()

        self.assertEqual(
            transliterator.transliterate("میرا نام احمد ہے"),
            "mera naam Ahmad hai",
        )
        self.assertEqual(
            transliterator.transliterate("آپ کیسے ہیں؟"),
            "aap kaise hain؟",
        )
        self.assertEqual(
            transliterator.transliterate("میں پاکستان سے ہوں"),
            "main Pakistan se hoon",
        )

    def test_transliterate_preserves_segment_text_when_word_timestamps_are_incomplete(self):
        model = unittest.mock.Mock()
        model.transcribe.return_value = (
            [
                SimpleNamespace(
                    start=0,
                    end=2,
                    text="میرا نام احمد ہے؟",
                    words=[
                        SimpleNamespace(word="میرا", start=0, end=0.8),
                        SimpleNamespace(word="نام", start=0.8, end=1.2),
                    ],
                )
            ],
            None,
        )
        transcriber = FasterWhisperTranscriber()
        with patch.object(transcriber, "_get_model", return_value=model):
            result = list(transcriber.transcribe(Path("audio.wav"), "transliterate"))

        self.assertEqual(result[0].text, "mera naam Ahmad hai؟")
        self.assertEqual([word.word for word in result[0].words], ["mera", "naam"])
        self.assertEqual(result[0].source_text, "میرا نام احمد ہے؟")

    def test_validate_segments_discards_invalid_timestamps_and_clips_duration(self):
        result = validate_segments(
            [
                RawSegment(-1, 2, "negative"),
                RawSegment(4, 4, "empty interval"),
                RawSegment(
                    1,
                    8,
                    "valid",
                    (CaptionWord("valid", 1.2, 2.0), CaptionWord("outside", 1, 9)),
                ),
                RawSegment(float("nan"), 3, "nan"),
            ],
            duration=5,
        )
        self.assertEqual(
            result,
            [RawSegment(1, 5, "valid", (CaptionWord("valid", 1.2, 2.0),))],
        )

    def test_validate_segments_returns_segments_in_audio_order(self):
        result = validate_segments(
            [
                RawSegment(4, 5, "second"),
                RawSegment(
                    1,
                    2,
                    "first",
                    (
                        CaptionWord("late", 1.5, 1.8),
                        CaptionWord("early", 1.1, 1.4),
                    ),
                ),
            ]
        )

        self.assertEqual([segment.text for segment in result], ["first", "second"])
        self.assertEqual(
            [word.word for word in result[0].words],
            ["early", "late"],
        )

    @patch("app.services.caption_service.extract_audio")
    def test_transcribe_video_uses_temporary_audio_and_returns_valid_segments(self, extract):
        with tempfile.TemporaryDirectory() as directory:
            video = Path(directory) / "video.mp4"
            video.write_bytes(b"video")
            transcriber = FakeTranscriber([RawSegment(0, 1.5, " Mujhe project ")])

            result = transcribe_video(video, transcriber, method="direct")

            extract.assert_called_once()
            self.assertEqual(result[0].text, "Mujhe project")
            self.assertEqual(transcriber.method, "direct")
            self.assertFalse(transcriber.audio_path.exists())

    def test_extract_audio_reports_missing_ffmpeg(self):
        with tempfile.TemporaryDirectory() as directory:
            video = Path(directory) / "video.mp4"
            audio = Path(directory) / "audio.wav"
            video.write_bytes(b"video")
            with self.assertRaises(CaptionProcessingError):
                extract_audio(video, audio, ffmpeg_binary="does-not-exist")


class FakeResponse:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, data):
        self.data = data

    def select(self, *_args):
        return self

    def eq(self, *_args):
        return self

    def in_(self, *_args):
        return self

    def update(self, *_args):
        return self

    def order(self, *_args, **_kwargs):
        return self

    def limit(self, *_args):
        return self

    def single(self):
        return self

    def execute(self):
        return FakeResponse(self.data)


class FakeClient:
    def __init__(self, data):
        self.data = data

    def table(self, _name):
        return FakeQuery(self.data)

    def rpc(self, name, params):
        self.rpc_call = (name, params)
        return FakeQuery([{"id": "job-1"}])


class CaptionRepositoryTests(unittest.TestCase):
    def test_active_job_is_loaded_from_durable_store(self):
        job = {"id": "job-1", "status": "queued"}
        repository = CaptionJobRepository(FakeClient([job]))
        self.assertEqual(repository.find_active("video-1", "user-1"), job)

    def test_claim_and_retry_use_database_state_transitions(self):
        client = FakeClient([])
        repository = CaptionJobRepository(client)

        self.assertEqual(repository.claim_next("worker-1", 60), {"id": "job-1"})
        self.assertEqual(client.rpc_call[0], "claim_next_caption_job")

        repository.retry_or_fail("job-1", "worker-1", "temporary failure", 30)
        self.assertEqual(client.rpc_call[0], "retry_caption_job")
        self.assertEqual(client.rpc_call[1]["p_error_message"], "temporary failure")

    def test_progress_uses_database_transition(self):
        client = FakeClient([])
        repository = CaptionJobRepository(client)

        repository.update_progress("job-1", "worker-1", 105, 2100)

        self.assertEqual(client.rpc_call[0], "update_caption_job_progress")
        self.assertEqual(
            client.rpc_call[1],
            {
                "p_job_id": "job-1",
                "p_worker_id": "worker-1",
                "p_progress": 99,
                "p_lease_seconds": 2100,
            },
        )

    def test_get_job_status_returns_current_status(self):
        repository = CaptionJobRepository(FakeClient([{"status": "processing"}]))
        self.assertEqual(repository.get_job_status("job-1"), "processing")

    def test_cancel_job_updates_only_owned_active_job(self):
        client = FakeClient([{"id": "job-1", "status": "cancelled"}])
        repository = CaptionJobRepository(client)

        self.assertEqual(
            repository.cancel_job("job-1", "user-1"),
            {"id": "job-1", "status": "cancelled"},
        )


if __name__ == "__main__":
    unittest.main()
