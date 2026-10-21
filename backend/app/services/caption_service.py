from __future__ import annotations

import logging
import math
import subprocess
import tempfile
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable, Protocol

logger = logging.getLogger(__name__)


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
    source_text: str | None = None


class Transcriber(Protocol):
    def transcribe(
        self,
        audio_path: Path,
        method: str,
        on_segment: Callable[[float], None] | None = None,
    ) -> Iterable[RawSegment]:
        ...


class FineTunedRomanWhisperTranscriber:
    """Whisper model implementation optimized for Urdu/English code-switched transcription on CPU."""

    _model: Any = None
    _model_key: tuple[str, str, str] | None = None
    _model_lock = threading.Lock()

    def __init__(
        self,
        model_path: str = "medium",
        device: str = "cpu",
        compute_type: str = "int8",
    ) -> None:
        self.model_path = model_path
        self.device = device
        self.compute_type = compute_type

    def _get_model(self) -> Any:
        key = (self.model_path, self.device, self.compute_type)
        with self._model_lock:
            if self._model is None or self._model_key != key:
                try:
                    from faster_whisper import WhisperModel

                    logger.info(
                        f"Loading Whisper model: {self.model_path} on device={self.device} compute_type={self.compute_type}"
                    )
                    
                    # CPU specific optimizations
                    self.__class__._model = WhisperModel(
                        self.model_path,
                        device=self.device,
                        compute_type=self.compute_type,
                        cpu_threads=4, # adjust based on your server's total CPU cores
                        num_workers=1,
                    )
                    self.__class__._model_key = key
                except Exception as exc:
                    raise CaptionProcessingError(
                        f"Unable to load Whisper model '{self.model_path}'"
                    ) from exc
            return self._model

    def transcribe(
        self,
        audio_path: Path,
        method: str = "direct",
        on_segment: Callable[[float], None] | None = None,
    ) -> Iterable[RawSegment]:
        model = self._get_model()

        try:
            segments, info = model.transcribe(
                str(audio_path),
                language="ur", # Force phonetic Urdu decoding
                vad_filter=True,
                vad_parameters=dict(min_silence_duration_ms=500),
                beam_size=5,
                word_timestamps=True,
                condition_on_previous_text=True, # Context retention
                initial_prompt=(
                    "اردو اور انگریزی کی ملی جلی گفتگو۔ "
                    "بولے گئے الفاظ کو جaisa suna gaya hai, "
                    "waisa hi transcribe karo. "
                    "English words ka Urdu mein tarjuma mat karo. "
                    "English words ko unki pronunciation ke mutabiq Urdu script mein likho. "
                    "Urdu words ko Urdu script mein likho. "
                    "Do not paraphrase, summarize, correct grammar, or omit words."
                    ),
            )

            for segment in segments:
                raw_text = str(segment.text).strip()
                words: list[CaptionWord] = []

                for word in segment.words or ():
                    word_text = str(word.word).strip()
                    if word_text:
                        words.append(
                            CaptionWord(
                                word=word_text,
                                start=float(word.start),
                                end=float(word.end),
                            )
                        )

                if raw_text:
                    raw_seg = RawSegment(
                        start=float(segment.start),
                        end=float(segment.end),
                        text=raw_text,
                        words=tuple(words),
                        source_text=raw_text,
                    )
                    if on_segment is not None:
                        on_segment(float(segment.end))
                    yield raw_seg

        except CaptionProcessingError:
            raise
        except Exception as exc:
            raise CaptionProcessingError("Whisper caption inference failed") from exc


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
    for segment in sorted(segments, key=lambda item: item.start):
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
                sorted(
                    (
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
                    ),
                    key=lambda word: word.start,
                )
            )
            validated.append(
                RawSegment(
                    segment.start,
                    end,
                    segment.text.strip(),
                    words,
                    segment.source_text,
                )
            )
    return validated


def transcribe_video(
    video_path: Path,
    transcriber: Transcriber,
    *,
    method: str = "direct",
    ffmpeg_binary: str = "ffmpeg",
    duration: float | None = None,
    on_progress: Callable[[float], None] | None = None,
) -> list[RawSegment]:
    with tempfile.TemporaryDirectory(prefix="pakcut-caption-") as temp_dir:
        audio_path = Path(temp_dir) / "audio.wav"
        extract_audio(video_path, audio_path, ffmpeg_binary)

        def handle_segment_end(current_end_seconds: float) -> None:
            if on_progress and duration and duration > 0:
                fraction = min(1.0, max(0.0, current_end_seconds / duration))
                on_progress(fraction)

        raw_segments_generator = transcriber.transcribe(
            audio_path, method, on_segment=handle_segment_end
        )

        collected_segments: list[RawSegment] = []
        for segment in raw_segments_generator:
            collected_segments.append(segment)

        return validate_segments(collected_segments, duration)