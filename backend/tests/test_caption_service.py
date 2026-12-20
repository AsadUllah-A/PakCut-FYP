import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from app.services.caption_service import (
    CaptionProcessingError,
    CaptionWord,
    DeepgramTranscriber,
    RawSegment,
    _deepgram_transcribe_file,
    extract_audio,
    select_deepgram_configuration,
    transcribe_video,
    validate_segments,
)
from app.services.caption_repository import CaptionJobRepository


class FakeTranscriber:
    def __init__(self, segments):
        self.segments = segments

    def transcribe(
        self,
        audio_path,
        method,
        on_segment=None,
        check_cancelled=None,
        *,
        speaking_language="urdu",
    ):
        self.audio_path = audio_path
        self.method = method
        self.check_cancelled = check_cancelled
        self.speaking_language = speaking_language
        return self.segments


class CaptionServiceTests(unittest.TestCase):
    def test_deepgram_sdk_v7_route_is_used(self):
        transcribe_file = MagicMock(return_value="response")
        client = SimpleNamespace(
            listen=SimpleNamespace(
                v1=SimpleNamespace(media=SimpleNamespace(transcribe_file=transcribe_file))
            )
        )

        self.assertEqual(
            _deepgram_transcribe_file(client, b"audio", "nova-3", "ur"),
            "response",
        )
        transcribe_file.assert_called_once_with(
            request=b"audio",
            model="nova-3",
            language="ur",
            smart_format=True,
            punctuate=True,
            utterances=True,
        )

    def test_deepgram_sdk_v3_rest_route_is_supported(self):
        transcribe_file = MagicMock(return_value="response")
        client = SimpleNamespace(
            listen=SimpleNamespace(
                rest=SimpleNamespace(
                    v=MagicMock(
                        return_value=SimpleNamespace(transcribe_file=transcribe_file)
                    )
                )
            )
        )

        self.assertEqual(
            _deepgram_transcribe_file(client, b"audio", "nova-3", "multi"),
            "response",
        )
        transcribe_file.assert_called_once_with(
            source={"buffer": b"audio"},
            options={
                "model": "nova-3",
                "language": "multi",
                "smart_format": True,
                "punctuate": True,
                "utterances": True,
            },
        )

    def test_select_deepgram_configuration_uses_nova3_for_urdu(self):
        configuration = select_deepgram_configuration("urdu", "nova-2cd")
        self.assertEqual(configuration.model, "nova-3")
        self.assertEqual(configuration.language, "ur")
        self.assertFalse(configuration.code_switching_supported)

    def test_select_deepgram_configuration_keeps_mix_explicitly_urdu(self):
        configuration = select_deepgram_configuration(
            "urdu_english_mix",
            "nova-3",
        )
        self.assertEqual(configuration.model, "nova-3")
        self.assertEqual(configuration.language, "ur")
        self.assertFalse(configuration.code_switching_supported)

    def test_select_deepgram_configuration_uses_english_model(self):
        configuration = select_deepgram_configuration("english", "nova-3")
        self.assertEqual(configuration.model, "nova-3")
        self.assertEqual(configuration.language, "en")
        self.assertFalse(configuration.code_switching_supported)

    def test_deepgram_permission_errors_are_not_retried(self):
        client = MagicMock()
        client.listen.v1.media.transcribe_file.side_effect = RuntimeError(
            "403 INSUFFICIENT_PERMISSIONS: Project does not have access to the requested model"
        )
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as temp_audio:
            temp_path = Path(temp_audio.name)
            temp_audio.write(b"audio")
        try:
            transcriber = DeepgramTranscriber(api_key="test-key", model="nova-2cd")
            with patch("deepgram.DeepgramClient", return_value=client):
                with self.assertRaisesRegex(
                    CaptionProcessingError,
                    "not authorized to use the configured Nova-3 model",
                ):
                    list(transcriber.transcribe(temp_path))
            client.listen.v1.media.transcribe_file.assert_called_once()
        finally:
            temp_path.unlink()

    @patch("app.services.caption_service.get_settings")
    def test_deepgram_transcriber_requires_api_key(self, mock_get_settings):
        mock_settings = MagicMock()
        mock_settings.deepgram_api_key = ""
        mock_get_settings.return_value = mock_settings

        with self.assertRaisesRegex(CaptionProcessingError, "Deepgram API key is missing"):
            DeepgramTranscriber(api_key="")

    @patch("deepgram.DeepgramClient")
    def test_deepgram_transcriber_parses_words_and_timestamps(self, mock_client_cls):
        mock_client = MagicMock()
        mock_client_cls.return_value = mock_client

        mock_response = SimpleNamespace(
            results=SimpleNamespace(
                channels=[
                    SimpleNamespace(
                        alternatives=[
                            SimpleNamespace(
                                transcript="سلام دنیا",
                                words=[
                                    SimpleNamespace(word="سلام", start=0.1, end=0.6),
                                    SimpleNamespace(word="دنیا", start=0.65, end=1.2),
                                ],
                            )
                        ]
                    )
                ],
                utterances=[
                    SimpleNamespace(
                        transcript="سلام دنیا",
                        start=0.1,
                        end=1.2,
                    )
                ],
            )
        )
        mock_client.listen.v1.media.transcribe_file.return_value = mock_response

        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as temp_audio:
            temp_path = Path(temp_audio.name)
            temp_audio.write(b"fake-audio-header-and-bytes")

        try:
            transcriber = DeepgramTranscriber(api_key="test-key", model="nova-2")
            result = list(transcriber.transcribe(temp_path, method="direct"))

            mock_client_cls.assert_called_once_with(
                api_key="test-key",
                timeout=120.0,
            )
            self.assertEqual(len(result), 1)
            self.assertEqual(result[0].text, "سلام دنیا")
            self.assertEqual(
                result[0].words,
                (
                    CaptionWord("سلام", 0.1, 0.6),
                    CaptionWord("دنیا", 0.65, 1.2),
                ),
            )
        finally:
            if temp_path.exists():
                temp_path.unlink()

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