from __future__ import annotations

import logging
import math
import os
import json
import subprocess
import tempfile
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable, Protocol

from dotenv import load_dotenv

from app.core.caption_options import CaptionLanguage, SpeakingLanguage

logger = logging.getLogger(__name__)

load_dotenv()


class CaptionProcessingError(RuntimeError):
    """A safe, client-facing caption processing failure."""


class CaptionCancelledError(CaptionProcessingError):
    """Raised when job is explicitly cancelled or worker stopped."""


def _contains_non_latin_letters(value: str) -> bool:
    return any(
        character.isalpha()
        and not ("a" <= character.lower() <= "z")
        for character in value
    )


def convert_urdu_to_roman(urdu_text: str) -> str:
    """Convert a single Urdu string for compatibility with existing callers."""
    result = _request_aligned_roman_urdu(urdu_text, [urdu_text])
    return result[0][1]


def _request_aligned_roman_urdu(
    segment_text: str,
    urdu_words: list[str],
) -> list[tuple[str, str]]:
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        raise RuntimeError(
            "GROQ_API_KEY is required for Roman Urdu captions. "
            "Configure it in the backend worker environment."
        )

    try:
        import groq

        client = groq.Groq(api_key=api_key, timeout=30.0)
        response = client.chat.completions.create(
            model="openai/gpt-oss-120b",
            temperature=0.1,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are an expert Urdu-English code-switched caption proofreader "
                        "and Roman Urdu transliterator. Use the full segment context to "
                        "identify the language of each input word.\n"
                        "Rules:\n"
                        "1. Process every input word individually and preserve its original "
                        "language.\n"
                        "2. If a word is English, keep it in English script in both "
                        "'corrected_urdu' and 'roman_urdu'. Correct only an obvious English "
                        "spelling error when the intended word is certain.\n"
                        "3. If a word is Urdu, correct only an obvious Urdu spelling error "
                        "in 'corrected_urdu', keeping it in Urdu script. Put its natural, "
                        "commonly used Roman Urdu transliteration in 'roman_urdu'.\n"
                        "4. Never translate words. English must remain English; Urdu must "
                        "be transliterated into Roman Urdu, not translated into English.\n"
                        "5. Preserve natural Urdu-English code-switching. Do not convert "
                        "English technical terms, app names, product names, or programming "
                        "terms into Urdu or Roman Urdu when they are spoken in English.\n"
                        "6. Determine language from the original word and segment context. "
                        "Do not classify a word as English merely because it sounds like "
                        "an English word. For ambiguous words, preserve the most likely "
                        "intended word and do not invent corrections.\n"
                        "7. Preserve the exact number and order of input words. Return "
                        "exactly one object per input word. Do not merge, split, omit, "
                        "duplicate, add, or reorder words.\n"
                        "8. Keep punctuation attached to its corresponding word and "
                        "preserve it in the output.\n"
                        "9. Preserve the original meaning, tone, and conversational style. "
                        "Do not paraphrase, summarize, rewrite, or correct grammar.\n"
                        "10. Return ONLY valid JSON in this exact schema: "
                        '{"words":[{"corrected_urdu":"...","roman_urdu":"..."}]}. '
                        "Do not include markdown, comments, or explanations."
                    ),
                },
                {
                    "role": "user",
                    "content": json.dumps(
                        {"segment": segment_text, "words": urdu_words},
                        ensure_ascii=False,
                    ),
                },
            ],
        )
        content = response.choices[0].message.content
        if not content or not content.strip():
            raise RuntimeError("Groq returned empty aligned Roman Urdu output")
        try:
            payload = json.loads(content)
        except json.JSONDecodeError as exc:
            raise RuntimeError("Groq returned malformed aligned Roman Urdu JSON") from exc

        items = payload.get("words") if isinstance(payload, dict) else None
        if not isinstance(items, list) or len(items) != len(urdu_words):
            raise RuntimeError("Groq returned an unaligned Roman Urdu word list")

        result: list[tuple[str, str]] = []
        for item in items:
            if not isinstance(item, dict):
                raise RuntimeError("Groq returned an invalid Roman Urdu word item")
            corrected = item.get("corrected_urdu")
            roman = item.get("roman_urdu")

            if (
                not isinstance(corrected, str)
                or not corrected.strip()
                or not isinstance(roman, str)
                or not roman.strip()
                or any(char.isspace() for char in roman.strip())
                or _contains_non_latin_letters(roman)
            ):
                raise RuntimeError("Groq returned invalid aligned Roman Urdu text")
            result.append((corrected.strip(), roman.strip()))
        return result
    except ImportError:
        logger.exception("Groq SDK is unavailable for Roman Urdu captions")
        raise RuntimeError("Groq SDK is unavailable for Roman Urdu captions") from None
    except groq.GroqError:
        logger.exception("Groq Roman Urdu transliteration request failed")
        raise RuntimeError("Groq Roman Urdu transliteration request failed") from None
    except Exception:
        logger.exception("Unexpected Roman Urdu transliteration failure")
        raise


def format_caption_text(
    text: str,
    caption_language: CaptionLanguage | str,
) -> str:
    try:
        language = CaptionLanguage(caption_language)
    except ValueError as exc:
        raise ValueError(f"Unsupported caption language: {caption_language}") from exc

    if language is CaptionLanguage.URDU:
        logger.info("Caption language route selected: Urdu; Groq skipped")
        return text
    logger.info("Caption language route selected: Roman Urdu; using Groq")
    return convert_urdu_to_roman(text)


def transliterate_caption_words(
    segment_text: str,
    words: tuple[CaptionWord, ...],
) -> tuple[str, tuple[CaptionWord, ...]]:
    if not words:
        raise RuntimeError("Roman Urdu captions require Whisper word timestamps")
    aligned = _request_aligned_roman_urdu(
        segment_text,
        [word.word for word in words],
    )
    roman_words = tuple(
        CaptionWord(roman, word.start, word.end)
        for word, (_, roman) in zip(words, aligned, strict=True)
    )
    return " ".join(word.word for word in roman_words), roman_words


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
        check_cancelled: Callable[[], bool] | None = None,
        *,
        speaking_language: SpeakingLanguage | str = SpeakingLanguage.URDU,
    ) -> Iterable[RawSegment]:
        ...


class FineTunedRomanWhisperTranscriber:
    """Whisper model implementation optimized for Urdu/English code-switched transcription on CPU/GPU."""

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

                    self.__class__._model = WhisperModel(
                        self.model_path,
                        device=self.device,
                        compute_type=self.compute_type,
                        cpu_threads=4,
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
        check_cancelled: Callable[[], bool] | None = None,
        *,
        speaking_language: SpeakingLanguage | str = SpeakingLanguage.URDU,
    ) -> Iterable[RawSegment]:
        model = self._get_model()

        try:
            segments, info = model.transcribe(
                str(audio_path),
                language="ur",
                vad_filter=True,
                vad_parameters=dict(min_silence_duration_ms=500),
                beam_size=5,
                word_timestamps=True,
                condition_on_previous_text=True,
                initial_prompt=(
                    "اردو اور انگریزی کی ملی جلی گفتگو۔ "
                    "بولے گئے الفاظ کو jaisa suna gaya hai, "
                    "waisa hi transcribe karo. "
                    "English words ka Urdu mein tarjuma mat karo. "
                    "English words ko unki pronunciation ke mutabiq Urdu script mein likho. "
                    "Urdu words ko Urdu script mein likho. "
                    "Do not paraphrase, summarize, correct grammar, or omit words."
                ),
            )

            for segment in segments:
                if check_cancelled and check_cancelled():
                    logger.info("Cancellation signal detected inside transcription loop.")
                    raise CaptionCancelledError("Job cancelled by user or system")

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
                    if method == "transliterate":
                        caption_text, output_words = transliterate_caption_words(
                            raw_text, tuple(words)
                        )
                    else:
                        caption_text = raw_text
                        output_words = tuple(words)
                    raw_seg = RawSegment(
                        start=float(segment.start),
                        end=float(segment.end),
                        text=caption_text,
                        words=output_words,
                        source_text=raw_text,
                    )
                    if on_segment is not None:
                        on_segment(float(segment.end))
                    yield raw_seg

        except CaptionProcessingError:
            raise
        except RuntimeError as exc:
            raise CaptionProcessingError(str(exc)) from exc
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
    speaking_language: SpeakingLanguage | str = SpeakingLanguage.URDU,
    ffmpeg_binary: str = "ffmpeg",
    duration: float | None = None,
    on_progress: Callable[[float], None] | None = None,
    check_cancelled: Callable[[], bool] | None = None,
) -> list[RawSegment]:
    with tempfile.TemporaryDirectory(prefix="pakcut-caption-") as temp_dir:
        audio_path = Path(temp_dir) / "audio.wav"
        extract_audio(video_path, audio_path, ffmpeg_binary)

        def handle_segment_end(current_end_seconds: float) -> None:
            if on_progress and duration and duration > 0:
                fraction = min(1.0, max(0.0, current_end_seconds / duration))
                on_progress(fraction)

        raw_segments_generator = transcriber.transcribe(
            audio_path,
            method,
            on_segment=handle_segment_end,
            check_cancelled=check_cancelled,
            speaking_language=speaking_language,
        )

        collected_segments: list[RawSegment] = []
        for segment in raw_segments_generator:
            if check_cancelled and check_cancelled():
                raise CaptionCancelledError("Caption processing cancelled")
            collected_segments.append(segment)

        return validate_segments(collected_segments, duration)