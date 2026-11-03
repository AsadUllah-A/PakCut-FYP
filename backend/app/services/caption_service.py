from __future__ import annotations

import json
import logging
import math
import os
import subprocess
import tempfile
import time

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable, Protocol

from dotenv import load_dotenv

from app.core.config import get_settings
from app.core.caption_options import CaptionLanguage, SpeakingLanguage

logger = logging.getLogger(__name__)

load_dotenv()

MAX_GROQ_WORDS_PER_REQUEST = 80
MIN_GROQ_SPLIT_WORDS = 20
GROQ_CONTEXT_WORDS = 12
GROQ_MAX_COMPLETION_TOKENS = 4096
GROQ_MAX_ATTEMPTS = 2
GROQ_MODEL = "openai/gpt-oss-120b"
GROQ_TEMPERATURE = 0.0
GROQ_TIMEOUT_SECONDS = 30.0
# Optional. Only sent to Groq when the env var is set ("low" | "medium" | "high").
# Verify support for your installed groq SDK + model in Groq docs before using it.
GROQ_REASONING_EFFORT = os.getenv("GROQ_REASONING_EFFORT")

# NOTE: the example below is illustrative. Replace it with a real Deepgram
# output from your own clips once you have a verified golden set.
ROMAN_URDU_SYSTEM_PROMPT = """\
You convert Pakistani Urdu ASR output (Urdu script, code-switched with English) \
into Roman Urdu captions, one output item per input word.

INPUT: a JSON object with
- "words": the ASR words to convert (authoritative output scope)
- "segment": the same words joined as text
- "context": surrounding words, only to help interpret "words"

OUTPUT per word:
- "corrected_urdu": the input word with an obvious ASR spelling error fixed, \
still in Urdu script, exactly one token. If no fix is needed, copy the input.
- "roman_urdu": the final caption token in Latin script, exactly one token.

RULES (in priority order):
1. ALIGNMENT: output length and order must exactly match "words". Never merge, \
split, reorder or omit. Neither field may ever contain whitespace. If an \
expression needs two words (e.g. "Gen Z") but the input has one token, join \
them into a single token ("GenZ").
2. ENGLISH WORDS: if the word is an English word written in Urdu script, output \
its standard English spelling, with standard capitalization for names and \
acronyms. Decide using the full sentence, not the single word. Never translate \
it and never spell it phonetically.
3. URDU WORDS: output natural Pakistani Roman Urdu in lowercase. Keep Urdu \
vocabulary Urdu even if it resembles an English word. Never translate to English.
4. UNCERTAINTY: if you cannot tell the intended word from context, \
transliterate what was heard. Do not guess a different word.
5. PRESERVATION: keep fillers, repetitions and incomplete words. Never add, \
remove, summarize or grammar-correct.
6. CONSISTENCY: the same word must get the same spelling within one request.

SPELLING STYLE (Roman Urdu has no standard; use these):
میں (I) -> main | میں (in) -> mein | نہیں -> nahi | ہے -> hai | ہیں -> hain | \
ہوں -> hoon | کیا -> kya | کیوں -> kyun | لیکن -> lekin | پھر -> phir | \
یار -> yaar | اچھا -> acha | مطلب -> matlab

ILLUSTRATIVE EXAMPLE (input words -> roman_urdu):
["مجھے","لگتا","ہے","کہ","جین","زی","بہت","کرنج","ہے"]
-> ["mujhe","lagta","hai","ke","Gen","Z","bohat","cringe","hai"]
"""


class CaptionProcessingError(RuntimeError):
    """A safe, client-facing caption processing failure."""


class CaptionCancelledError(CaptionProcessingError):
    """Raised when job is explicitly cancelled or worker stopped."""


class RomanUrduAlignmentError(CaptionProcessingError):
    """Groq returned output that is malformed or not aligned to the input words.

    Kept as a separate type so only this failure mode triggers the
    smaller-chunk fallback; network/auth errors do not.
    """


def _deepgram_transcribe_file(
    client: Any,
    audio_data: bytes,
    model: str,
) -> Any:
    """Call the installed Deepgram SDK without assuming one client generation."""
    listen = client.listen
    v1 = getattr(listen, "v1", None)
    media = getattr(v1, "media", None) if v1 is not None else None
    if media is not None and hasattr(media, "transcribe_file"):
        return media.transcribe_file(
            request=audio_data,
            model=model,
            language="ur",
            smart_format=True,
            punctuate=True,
            utterances=True,
        )

    rest = getattr(listen, "rest", None)
    if rest is not None:
        return rest.v("1").transcribe_file(
            source={"buffer": audio_data},
            options={
                "model": model,
                "language": "ur",
                "smart_format": True,
                "punctuate": True,
                "utterances": True,
            },
        )

    raise CaptionProcessingError(
        "Installed Deepgram SDK does not expose a supported file transcription client"
    )


def _contains_non_latin_letters(value: str) -> bool:
    """Check if a string contains non-Latin alphabet characters (e.g. Urdu script)."""
    return any(
        character.isalpha()
        and not ("a" <= character.lower() <= "z")
        for character in value
    )


# The conversion boundary is deliberately strict: an unaligned model response
# must fail the caption job rather than corrupting word-level timing.
def _validate_aligned_roman_response(
    payload: object,
    source_words: list[str],
) -> list[tuple[str, str]]:
    if not isinstance(payload, dict):
        raise RomanUrduAlignmentError("Groq returned a non-object response")

    items = payload.get("words")
    if not isinstance(items, list) or len(items) != len(source_words):
        got = len(items) if isinstance(items, list) else "n/a"
        raise RomanUrduAlignmentError(
            "Groq Roman Urdu response is unaligned with the transcript words: "
            f"expected {len(source_words)} items, got {got}"
        )

    result: list[tuple[str, str]] = []
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            raise RomanUrduAlignmentError(
                f"Groq Roman Urdu response contains an invalid word at index {index}"
            )
        corrected = item.get("corrected_urdu")
        roman = item.get("roman_urdu")
        if not isinstance(corrected, str) or not corrected.strip():
            raise RomanUrduAlignmentError(
                f"Groq Roman Urdu response has no corrected word at index {index}"
            )
        if any(character.isspace() for character in corrected.strip()):
            raise RomanUrduAlignmentError(
                f"Groq corrected word is not aligned at index {index}"
            )
        if not isinstance(roman, str) or not roman.strip():
            raise RomanUrduAlignmentError(
                f"Groq Roman Urdu response has no Roman Urdu word at index {index}"
            )
        roman = roman.strip()
        if _contains_non_latin_letters(roman):
            raise RomanUrduAlignmentError(
                f"Groq Roman Urdu response contains Urdu script at index {index}"
            )
        if any(character.isspace() for character in roman):
            raise RomanUrduAlignmentError(
                f"Groq Roman Urdu response split an aligned word at index {index}"
            )
        result.append((corrected.strip(), roman))
    return result


def _build_roman_response_schema(word_count: int) -> dict[str, Any]:
    return {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "words": {
                "type": "array",
                "minItems": word_count,
                "maxItems": word_count,
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "corrected_urdu": {"type": "string"},
                        "roman_urdu": {"type": "string"},
                    },
                    "required": ["corrected_urdu", "roman_urdu"],
                },
            }
        },
        "required": ["words"],
    }


def _get_groq_client() -> Any:
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        raise CaptionProcessingError(
            "GROQ_API_KEY is missing; Roman Urdu conversion is unavailable."
        )

    try:
        import groq
    except ImportError as exc:
        raise CaptionProcessingError(
            "Groq SDK is not installed; Roman Urdu conversion is unavailable."
        ) from exc

    return groq.Groq(api_key=api_key, timeout=GROQ_TIMEOUT_SECONDS)


def _convert_roman_chunk(
    client: Any,
    segment_text: str,
    urdu_words: list[str],
    context_text: str | None,
) -> list[tuple[str, str]]:
    """Convert one chunk (<= MAX_GROQ_WORDS_PER_REQUEST words) with retries.

    On an invalid response, the rejection reason is fed back to the model on
    the next attempt so the retry is informed instead of a blind re-roll.
    """
    response_format = {
        "type": "json_schema",
        "json_schema": {
            "name": "aligned_roman_urdu",
            "strict": True,
            "schema": _build_roman_response_schema(len(urdu_words)),
        },
    }
    messages: list[dict[str, str]] = [
        {"role": "system", "content": ROMAN_URDU_SYSTEM_PROMPT},
        {
            "role": "user",
            "content": json.dumps(
                {
                    "segment": segment_text,
                    "context": context_text or segment_text,
                    "words": urdu_words,
                },
                ensure_ascii=False,
            ),
        },
    ]
    extra_kwargs: dict[str, Any] = {}
    if GROQ_REASONING_EFFORT:
        extra_kwargs["reasoning_effort"] = GROQ_REASONING_EFFORT

    last_error: Exception | None = None
    is_alignment_failure = False

    for attempt in range(1, GROQ_MAX_ATTEMPTS + 1):
        try:
            response = client.chat.completions.create(
                model=GROQ_MODEL,
                temperature=GROQ_TEMPERATURE,
                max_completion_tokens=GROQ_MAX_COMPLETION_TOKENS,
                response_format=response_format,
                messages=messages,
                **extra_kwargs,
            )
            content = response.choices[0].message.content
            if not isinstance(content, str) or not content.strip():
                raise RomanUrduAlignmentError("Groq returned an empty response")
            try:
                parsed = json.loads(content)
            except json.JSONDecodeError as exc:
                raise RomanUrduAlignmentError(
                    "Groq returned invalid JSON"
                ) from exc
            return _validate_aligned_roman_response(parsed, urdu_words)
        except RomanUrduAlignmentError as exc:
            last_error = exc
            is_alignment_failure = True
            logger.warning(
                "Groq Roman Urdu response attempt %d/%d was invalid: %s",
                attempt,
                GROQ_MAX_ATTEMPTS,
                exc,
            )
            if attempt < GROQ_MAX_ATTEMPTS:
                # Feed the exact rejection reason back for the next attempt.
                messages = [
                    *messages[:2],
                    {
                        "role": "user",
                        "content": (
                            f"Your previous output was rejected: {exc}. "
                            f"Return exactly {len(urdu_words)} items, one per "
                            "input word, with no whitespace inside any value."
                        ),
                    },
                ]
        except (AttributeError, IndexError, TypeError) as exc:
            last_error = exc
            is_alignment_failure = True
            logger.warning(
                "Groq Roman Urdu response attempt %d/%d was malformed",
                attempt,
                GROQ_MAX_ATTEMPTS,
            )
        except Exception as exc:
            last_error = exc
            is_alignment_failure = False
            logger.warning(
                "Groq Roman Urdu request attempt %d/%d failed: %s",
                attempt,
                GROQ_MAX_ATTEMPTS,
                type(exc).__name__,
            )
        if attempt < GROQ_MAX_ATTEMPTS:
            time.sleep(0.5)

    message = (
        "Groq Roman Urdu conversion failed; the original Urdu transcript was not "
        f"replaced with an unsafe transliteration: {last_error}"
    )
    error_type = (
        RomanUrduAlignmentError if is_alignment_failure else CaptionProcessingError
    )
    raise error_type(message) from last_error


def _request_aligned_roman_urdu(
    segment_text: str,
    urdu_words: list[str],
    *,
    context_text: str | None = None,
) -> list[tuple[str, str]]:
    if not urdu_words:
        return []

    if len(urdu_words) > MAX_GROQ_WORDS_PER_REQUEST:
        converted: list[tuple[str, str]] = []
        for start in range(0, len(urdu_words), MAX_GROQ_WORDS_PER_REQUEST):
            end = min(start + MAX_GROQ_WORDS_PER_REQUEST, len(urdu_words))
            context_start = max(0, start - GROQ_CONTEXT_WORDS)
            context_end = min(len(urdu_words), end + GROQ_CONTEXT_WORDS)
            context = " ".join(urdu_words[context_start:context_end])
            converted.extend(
                _request_aligned_roman_urdu(
                    " ".join(urdu_words[start:end]),
                    urdu_words[start:end],
                    context_text=context,
                )
            )
        return converted

    client = _get_groq_client()

    try:
        return _convert_roman_chunk(client, segment_text, urdu_words, context_text)
    except RomanUrduAlignmentError:
        if len(urdu_words) <= MIN_GROQ_SPLIT_WORDS:
            raise
        # Fallback: a smaller chunk is easier for the model to keep aligned.
        midpoint = len(urdu_words) // 2
        logger.warning(
            "Splitting %d-word chunk into %d + %d after alignment failure",
            len(urdu_words),
            midpoint,
            len(urdu_words) - midpoint,
        )
        left = urdu_words[:midpoint]
        right = urdu_words[midpoint:]
        context = context_text or segment_text
        return [
            *_request_aligned_roman_urdu(
                " ".join(left), left, context_text=context
            ),
            *_request_aligned_roman_urdu(
                " ".join(right), right, context_text=context
            ),
        ]


def convert_urdu_to_roman(urdu_text: str) -> str:
    words = urdu_text.split()
    if not words:
        return ""
    return " ".join(
        roman_word
        for _, roman_word in _request_aligned_roman_urdu(urdu_text, words)
    )


def format_caption_text(
    text: str,
    caption_language: CaptionLanguage | str,
) -> str:
    try:
        language = CaptionLanguage(caption_language)
    except ValueError as exc:
        raise ValueError(
            f"Unsupported caption language: {caption_language}"
        ) from exc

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
        return "", ()

    aligned = _request_aligned_roman_urdu(
        segment_text,
        [word.word for word in words],
    )
    if len(aligned) != len(words):
        raise CaptionProcessingError(
            "Roman Urdu conversion returned an unaligned word count"
        )

    roman_words = tuple(
        CaptionWord(
            word=roman,
            start=word.start,
            end=word.end,
        )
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


class DeepgramTranscriber:
    """Deepgram Speech-to-Text API implementation for Urdu and mixed speech recognition."""

    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
    ) -> None:
        settings = get_settings()
        self.api_key = api_key or settings.deepgram_api_key
        self.model = model or settings.deepgram_model or "nova-3-general"

        if not self.api_key:
            raise CaptionProcessingError(
                "Deepgram API key is missing. Set DEEPGRAM_API_KEY in environment variables."
            )

    def transcribe(
        self,
        audio_path: Path,
        method: str = "direct",
        on_segment: Callable[[float], None] | None = None,
        check_cancelled: Callable[[], bool] | None = None,
        *,
        speaking_language: SpeakingLanguage | str = SpeakingLanguage.URDU,
    ) -> Iterable[RawSegment]:
        try:
            selected_language = SpeakingLanguage(speaking_language)
        except ValueError as exc:
            raise CaptionProcessingError(
                f"Unsupported speaking language: {speaking_language}"
            ) from exc

        if not audio_path.is_file() or audio_path.stat().st_size == 0:
            raise CaptionProcessingError("Invalid or empty audio file for Deepgram transcription")

        try:
            from deepgram import DeepgramClient
        except ImportError as exc:
            logger.exception("deepgram-sdk is not installed")
            raise CaptionProcessingError(
                "Deepgram SDK is not installed in the environment."
            ) from exc

        try:
            client = DeepgramClient(api_key=self.api_key)

            with open(audio_path, "rb") as audio_file:
                buffer_data = audio_file.read()

            if check_cancelled and check_cancelled():
                raise CaptionCancelledError("Job cancelled before sending to Deepgram")

            logger.info(
                "Sending audio to Deepgram API model=%s speaking_language=%s bytes=%d",
                self.model,
                selected_language.value,
                len(buffer_data),
            )
            if selected_language is SpeakingLanguage.URDU_ENGLISH_MIX:
                logger.warning(
                    "Deepgram has no provider-specific urdu_english_mix language "
                    "code in this integration; using Urdu recognition and preserving "
                    "English tokens when returned by the provider"
                )

            models_to_try = [self.model, "nova-3-general", "general", "nova-3"]
            models_to_try = list(dict.fromkeys(models_to_try))

            response = None
            last_exception = None

            for m in models_to_try:
                try:
                    response = _deepgram_transcribe_file(client, buffer_data, m)
                    break
                except Exception as model_exc:
                    last_exception = model_exc
                    err_msg = str(model_exc)
                    if "No such model/language/tier combination" in err_msg or "400" in err_msg:
                        logger.warning(
                            "Model '%s' not supported for Urdu. Retrying with alternative model...",
                            m,
                        )
                        continue
                    raise

            if response is None and last_exception is not None:
                raise last_exception

        except CaptionCancelledError:
            raise
        except Exception as exc:
            logger.exception("Deepgram API request failed")
            raise CaptionProcessingError(
                f"Deepgram transcription request failed: {str(exc)}"
            ) from exc

        if check_cancelled and check_cancelled():
            raise CaptionCancelledError("Job cancelled after Deepgram transcription response")

        try:
            channels = response.results.channels if response and response.results else []
            if not channels or not channels[0].alternatives:
                logger.warning("Deepgram returned no transcript channels or alternatives")
                return []

            alternative = channels[0].alternatives[0]
            raw_words = alternative.words or []
            utterances = getattr(response.results, "utterances", None) or []

            word_objs: list[CaptionWord] = []
            for w in raw_words:
                word_str = str(getattr(w, "word", "")).strip()
                if word_str:
                    word_objs.append(
                        CaptionWord(
                            word=word_str,
                            start=float(getattr(w, "start", 0.0)),
                            end=float(getattr(w, "end", 0.0)),
                        )
                    )

            if not word_objs and not alternative.transcript:
                logger.info("Deepgram transcription output is empty")
                return []

            segments_to_process: list[tuple[float, float, str, tuple[CaptionWord, ...]]] = []

            if utterances:
                for utt in utterances:
                    utt_text = str(getattr(utt, "transcript", "")).strip()
                    utt_start = float(getattr(utt, "start", 0.0))
                    utt_end = float(getattr(utt, "end", 0.0))

                    utt_words = tuple(
                        w for w in word_objs if w.start >= utt_start - 0.05 and w.end <= utt_end + 0.05
                    )

                    if utt_text:
                        segments_to_process.append((utt_start, utt_end, utt_text, utt_words))
            else:
                full_text = str(alternative.transcript).strip()
                if full_text and word_objs:
                    seg_start = word_objs[0].start
                    seg_end = word_objs[-1].end
                    segments_to_process.append((seg_start, seg_end, full_text, tuple(word_objs)))

            for seg_start, seg_end, raw_text, words in segments_to_process:
                if check_cancelled and check_cancelled():
                    raise CaptionCancelledError("Job cancelled inside segment processing loop")

                if method == "transliterate":
                    caption_text, output_words = transliterate_caption_words(
                        raw_text,
                        words,
                    )
                else:
                    caption_text = raw_text
                    output_words = words

                raw_seg = RawSegment(
                    start=seg_start,
                    end=seg_end,
                    text=caption_text,
                    words=output_words,
                    source_text=raw_text,
                )

                if on_segment is not None:
                    on_segment(seg_end)

                yield raw_seg

        except CaptionProcessingError:
            raise
        except Exception as exc:
            logger.exception("Failed to parse Deepgram response payload")
            raise CaptionProcessingError(
                "Error processing Deepgram transcription response"
            ) from exc


def extract_audio(
    video_path: Path,
    audio_path: Path,
    ffmpeg_binary: str = "ffmpeg",
) -> None:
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
        raise CaptionProcessingError(
            "FFmpeg is not installed or configured"
        ) from exc

    except subprocess.CalledProcessError as exc:
        raise CaptionProcessingError(
            "Video has no readable audio track"
        ) from exc

    except subprocess.TimeoutExpired as exc:
        raise CaptionProcessingError("Audio extraction timed out") from exc


def probe_duration(
    video_path: Path,
    ffprobe_binary: str = "ffprobe",
) -> float:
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

    except (
        FileNotFoundError,
        subprocess.CalledProcessError,
        subprocess.TimeoutExpired,
        ValueError,
    ) as exc:
        raise CaptionProcessingError(
            "Unable to read video duration"
        ) from exc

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
                fraction = min(
                    1.0,
                    max(0.0, current_end_seconds / duration),
                )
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