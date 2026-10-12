from __future__ import annotations

import math
import subprocess
import tempfile
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable, Protocol


class CaptionProcessingError(RuntimeError):
    """A safe, client-facing caption processing failure."""


@dataclass(frozen=True)
class CaptionWord:
    word: str
    start: float
    end: float


@dataclass(frozen=True)
class RawSegment:
    start: float
    end: float
    text: str
    words: tuple[CaptionWord, ...] = ()


class Transcriber(Protocol):
    def transcribe(self, audio_path: Path, method: str) -> Iterable[RawSegment]:
        ...


class UrduTransliterator(Protocol):
    def transliterate(self, text: str) -> str:
        ...


class Urdu2RomanTransliterator:
    """Adapter for the available Urdu-to-Roman transliteration packages."""

    @staticmethod
    def _convert(text: str) -> str:
        from importlib import import_module

        candidate_modules = [
            "urdu2roman",
            "roman to urdu.lig_to_rom",
            "roman to urdu",
            "roman_to_urdu",
        ]

        for module_name in candidate_modules:
            try:
                converter = import_module(module_name)
            except ModuleNotFoundError:
                continue

            for attribute_name in ("lig_to_roman", "transliterate"):
                method = getattr(converter, attribute_name, None)
                if callable(method):
                    converted = method(text)
                    if isinstance(converted, str):
                        return converted
                    break

        raise CaptionProcessingError("Urdu transliteration package is unavailable")

    def transliterate(self, text: str) -> str:
        try:
            converted = self._convert(text)
        except CaptionProcessingError:
            raise
        except Exception as exc:
            raise CaptionProcessingError("Urdu transliteration failed") from exc
        if not isinstance(converted, str) or not converted.strip():
            raise CaptionProcessingError("Urdu transliteration returned no text")
        return converted


class FasterWhisperTranscriber:
    _model: Any = None
    _model_key: tuple[str, str, str] | None = None
    _model_lock = threading.Lock()

    def __init__(
        self,
        model_name: str = "medium",
        device: str = "cpu",
        compute_type: str = "int8",
        transliterator: UrduTransliterator | None = None,
    ) -> None:
        self.model_name = model_name
        self.device = device
        self.compute_type = compute_type
        self.transliterator = transliterator or Urdu2RomanTransliterator()

    def _get_model(self) -> Any:
        key = (self.model_name, self.device, self.compute_type)
        with self._model_lock:
            if self._model is None or self._model_key != key:
                try:
                    from faster_whisper import WhisperModel

                    self.__class__._model = WhisperModel(
                        self.model_name,
                        device=self.device,
                        compute_type=self.compute_type,
                    )
                    self.__class__._model_key = key
                except Exception as exc:
                    raise CaptionProcessingError("Unable to load the caption model") from exc
            return self._model

    def transcribe(self, audio_path: Path, method: str) -> Iterable[RawSegment]:
        model = self._get_model()
        language = "ur" if method == "transliterate" else None
        try:
            segments, _ = model.transcribe(
                str(audio_path),
                language=language,
                vad_filter=True,
                beam_size=5,
                word_timestamps=True,
            )
            for segment in segments:
                text = str(segment.text).strip()
                if method == "transliterate":
                    text = self.transliterator.transliterate(text)
                if text:
                    words: list[CaptionWord] = []
                    for word in segment.words or ():
                        word_text = str(word.word).strip()
                        if method == "transliterate":
                            word_text = self.transliterator.transliterate(word_text)
                        if word_text:
                            words.append(
                                CaptionWord(
                                    word=word_text,
                                    start=float(word.start),
                                    end=float(word.end),
                                )
                            )
                    yield RawSegment(
                        float(segment.start),
                        float(segment.end),
                        text,
                        tuple(words),
                    )
        except CaptionProcessingError:
            raise
        except Exception as exc:
            raise CaptionProcessingError("Caption inference failed") from exc


def extract_audio(video_path: Path, audio_path: Path, ffmpeg_binary: str = "ffmpeg") -> None:
    if not video_path.is_file():
        raise CaptionProcessingError("Video file is unavailable")
    command = [
        ffmpeg_binary,
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(video_path),
        "-map",
        "0:a:0",
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-f",
        "wav",
        str(audio_path),
    ]
    try:
        subprocess.run(
            command,
            check=True,
            capture_output=True,
            text=True,
            timeout=300,
        )
    except FileNotFoundError as exc:
        raise CaptionProcessingError("FFmpeg is not installed or configured") from exc
    except subprocess.CalledProcessError as exc:
        raise CaptionProcessingError("Video has no readable audio track") from exc
    except subprocess.TimeoutExpired as exc:
        raise CaptionProcessingError("Audio extraction timed out") from exc


def probe_duration(video_path: Path, ffprobe_binary: str = "ffprobe") -> float:
    try:
        result = subprocess.run(
            [
                ffprobe_binary,
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(video_path),
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=30,
        )
        duration = float(result.stdout.strip())
    except (FileNotFoundError, subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError) as exc:
        raise CaptionProcessingError("Unable to read video duration") from exc
    if not math.isfinite(duration) or duration <= 0:
        raise CaptionProcessingError("Video duration is invalid")
    return duration


def validate_segments(
    segments: Iterable[RawSegment],
    duration: float | None = None,
) -> list[RawSegment]:
    validated: list[RawSegment] = []
    for segment in segments:
        if (
            not math.isfinite(segment.start)
            or not math.isfinite(segment.end)
            or segment.start < 0
            or segment.end <= segment.start
            or not segment.text.strip()
        ):
            continue
        end = min(segment.end, duration) if duration is not None else segment.end
        if end > segment.start:
            words = tuple(
                word
                for word in segment.words
                if (
                    math.isfinite(word.start)
                    and math.isfinite(word.end)
                    and word.start >= segment.start
                    and word.end > word.start
                    and word.end <= end
                    and word.word.strip()
                )
            )
            validated.append(RawSegment(segment.start, end, segment.text.strip(), words))
    return validated


def transcribe_video(
    video_path: Path,
    transcriber: Transcriber,
    *,
    method: str,
    ffmpeg_binary: str = "ffmpeg",
    duration: float | None = None,
    on_progress: Callable[[float], None] | None = None,
) -> list[RawSegment]:
    with tempfile.TemporaryDirectory(prefix="pakcut-caption-") as temp_dir:
        audio_path = Path(temp_dir) / "audio.wav"
        extract_audio(video_path, audio_path, ffmpeg_binary)
        
        raw_segments_generator = transcriber.transcribe(audio_path, method)

        if on_progress is None or duration is None or duration <= 0:
            return validate_segments(list(raw_segments_generator), duration)

        collected_segments: list[RawSegment] = []
        for segment in raw_segments_generator:
            collected_segments.append(segment)
            fraction = min(1.0, max(0.0, segment.end / duration))
            on_progress(fraction)

        return validate_segments(collected_segments, duration)