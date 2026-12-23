from __future__ import annotations

import json
import logging
import math
import os
import re
import subprocess
import tempfile
import time
import unicodedata

from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any, Callable, Iterable, Protocol

from app.core.config import get_settings
from app.core.caption_options import CaptionLanguage, SpeakingLanguage

logger = logging.getLogger(__name__)


def _load_dotenv() -> None:
    """Load basic .env assignments without requiring python-dotenv."""
    env_file = Path.cwd() / ".env"
    if not env_file.is_file():
        return

    try:
        lines = env_file.read_text(encoding="utf-8").splitlines()
    except OSError:
        logger.debug("Unable to read %s", env_file, exc_info=True)
        return

    for line in lines:
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        key, separator, value = line.partition("=")
        if not separator or not key.strip():
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
            value = value[1:-1]
        os.environ.setdefault(key.strip(), value)


_load_dotenv()

MAX_GROQ_WORDS_PER_REQUEST = 80
MIN_GROQ_SPLIT_WORDS = 20
GROQ_CONTEXT_WORDS = 12
# Urdu-script pass: larger batches give more context and far fewer requests.
URDU_SCRIPT_WORDS_PER_REQUEST = 120
URDU_SCRIPT_MAX_ATTEMPTS = 3
GROQ_MAX_COMPLETION_TOKENS = 4096
GROQ_MAX_ATTEMPTS = 2
GROQ_MODEL = "openai/gpt-oss-120b"
GROQ_TEMPERATURE = 0.0
GROQ_TIMEOUT_SECONDS = 30.0
# Optional. Only sent to Groq when the env var is set ("low" | "medium" | "high").
# Verify support for your installed groq SDK + model in Groq docs before using it.
GROQ_REASONING_EFFORT = os.getenv("GROQ_REASONING_EFFORT")

# NOTE: the examples below are built from words you reported from a real clip.
# Extend them with verified Deepgram outputs from your own golden set.
ROMAN_URDU_SYSTEM_PROMPT = """\
You repair and convert noisy Pakistani Urdu ASR output into clean Roman Urdu \
captions.

The speaker mixes Urdu with English. The ASR is weak on English spoken with a \
Pakistani accent: it writes what it HEARD, so an English word, name, acronym \
or number often comes back as other words that merely sound similar. Your main \
job is to recover what the speaker actually meant, using the meaning of the \
whole sentence, and to output the correct form.

INPUT: a JSON object with
- "words": the ASR words, each as {"index": n, "word": "..."} (authoritative \
output scope). A word may be in Urdu script or already in Latin script.
- "segment": the same words joined as text
- "context": surrounding words, only to help interpret "words"

OUTPUT: "groups", an ordered list. Each group is one caption token:
- "text": the final caption text, in Latin script
- "source_start": index of the first input word this group was made from
- "source_end": index of the last input word this group was made from \
(inclusive; equal to source_start for a single word)

METHOD (do this for every request):
1. Read the whole "segment" and "context" first. Work out the topic and what \
each sentence means.
2. For each word decide: is it an Urdu word, or an English word / number / name \
(correct or distorted)?
3. For every English-looking word or number ask: "Does this, as written, make \
sense in this sentence?" A word being valid English is NOT proof that it is \
correct. If it does not fit, find the English word, phrase, acronym or number \
that (a) sounds similar when spoken with a Pakistani accent and (b) fits the \
grammar and meaning of the sentence, and use that.
4. Only then write the groups.

WHEN TO CORRECT:
- Correct when the written words break the sentence's meaning or grammar AND a \
similar-sounding replacement fits clearly.
- Do NOT correct words that already fit ("he is ill" stays "ill").
- Never change the speaker's meaning. Never add content that was not spoken. \
Never translate Urdu to English or English to Urdu.
- If two readings are equally plausible, keep the most literal one.

NUMBERS, ACRONYMS AND TERMS:
- Spoken English numbers, scores, years, amounts and percentages are written in \
their standard form: "four point o" -> "4.0", "twenty twenty four" -> "2024".
- Spoken letters that form an acronym are written as the acronym: \
"ji pi e" -> "GPA" (also CGPA, CEO, AI, etc., when the context supports it).
- Brands, names and technical terms use their standard spelling and capitalization.
- Plain Urdu number words in an Urdu sentence stay Roman Urdu (char, paanch).

GROUPING RULES (hard constraints, checked by code):
- The groups must be in order and must cover every input word exactly once: the \
first group starts at index 0, each next group starts at (previous source_end + \
1), and the last group ends at the final index. No gaps, no overlaps, no \
reordering.
- Default: one input word becomes one group (source_start = source_end).
- Merge consecutive input words into ONE group when the ASR split a single \
English term, number, acronym or name across several tokens. Example: indices \
2 to 7 "for point o ji pi e" become one group "4.0 GPA".
- One input word may become a contraction or a short phrase in one group \
("am" -> "I'm", "ill" -> "I'll", "janz" -> "Gen Z").
- Never output an empty text. Never skip an input word without covering it in \
some group.
- A group's text may contain a space only when it is a standard written form \
("4.0 GPA", "Gen Z").

URDU WORDS AND STYLE:
- Urdu words: natural Pakistani Roman Urdu in lowercase. Keep Urdu vocabulary \
Urdu even if it resembles an English word.
- Keep fillers, repetitions and incomplete words. Do not summarize or fix grammar.
- The same word gets the same spelling within one request.
- Use only plain ASCII letters, digits, "." and the straight apostrophe (').
- Spelling style: میں (I) -> main | میں (in) -> mein | نہیں -> nahi | \
ہے -> hai | ہیں -> hain | ہوں -> hoon | کیا -> kya | کیوں -> kyun | \
لیکن -> lekin | پھر -> phir | یار -> yaar | اچھا -> acha | مطلب -> matlab | \
پاس -> paas

TYPICAL DISTORTIONS (heard -> intended). These show the kind of error to look \
for. They are not a lookup table: decide from the sentence every time.
markbook -> MacBook | build -> by | am -> I'm | comment -> computer | \
science -> scientist | sign -> saying | it -> which | ill -> I'll | \
stair type -> stereotypes | for point o ji pi e -> 4.0 GPA

EXAMPLES (each word shown as index word; groups shown as text[start-end]):
Input: 0 Masters | 1 mein | 2 for | 3 point | 4 o | 5 ji | 6 pi | 7 e | 8 le | 9 ke
Groups: Masters[0-0] mein[1-1] 4.0 GPA[2-7] le[8-8] ke[9-9]

Input: 0 yani | 1 stair | 2 type | 3 ki | 4 aisi
Groups: yani[0-0] stereotypes[1-2] ki[3-3] aisi[4-4]

Input: 0 build | 1 profession | 2 am | 3 comment | 4 science
Groups: by[0-0] profession[1-1] I'm[2-2] computer[3-3] scientist[4-4]

Input: 0 ill | 1 call | 2 you | 3 kal
Groups: I'll[0-0] call[1-1] you[2-2] kal[3-3]

Input: 0 he | 1 is | 2 ill | 3 since | 4 monday
Groups: he[0-0] is[1-1] ill[2-2] since[3-3] monday[4-4]
"""

URDU_SCRIPT_SYSTEM_PROMPT = """\
You finish Pakistani Urdu captions. The speaker mixes Urdu with English, and the \
ASR left some words in Latin letters. Write those words in Urdu script, exactly \
as a Pakistani reader would expect to see the spoken word.

INPUT: a JSON object with
- "context": the surrounding transcript, only to understand the words
- "words": the Latin-script words to rewrite, each as {"index": n, "word": "..."}

OUTPUT: "items", one {"index": n, "text": "..."} for every input word, with the \
same index.

RULES:
- TRANSLITERATE, NEVER TRANSLATE. Keep the English word and write its sound in \
Urdu script: color -> کلر (not رنگ), phone -> فون, video -> ویڈیو, \
school -> اسکول, computer -> کمپیوٹر.
- The ASR often invents words that do not exist in English, or splits one term \
into two. NEVER spell out such a wrong word by its letters. First work out the \
real word: it sounds similar and fits the meaning of the whole context. Then \
write that real word: "entery" -> entry -> انٹری, "scoard" -> squad -> اسکواڈ, \
"geam" -> gem -> جیم.
- Read neighbouring words together. When two of them are one broken term, give each \
index its own part of the corrected term: "gem" + "strone" -> gemstone -> \
"جیم" + "اسٹون".
- Spell the same word the same way everywhere.
- If a word is really an Urdu word in Latin letters, write its normal Urdu \
spelling: nahi -> نہیں.
- Names and brands: the common Pakistani Urdu spelling. iPhone -> آئی فون.
- Acronyms: write the letter names. GPA -> جی پی اے, AI -> اے آئی.
- Rewrite only the given word. Do not add, merge or drop words, and do not repeat \
neighbouring words from the context.
- Every "text" must contain Urdu script and no Latin letters. Digits may stay.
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
    language: str,
) -> Any:
    """Call the installed Deepgram SDK without assuming one client generation."""
    listen = client.listen
    v1 = getattr(listen, "v1", None)
    media = getattr(v1, "media", None) if v1 is not None else None
    if media is not None and hasattr(media, "transcribe_file"):
        return media.transcribe_file(
            request=audio_data,
            model=model,
            language=language,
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
                "language": language,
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


@dataclass(frozen=True)
class AlignedGroup:
    """One caption token and the contiguous input words [start, end] it covers."""

    text: str
    start: int
    end: int


# The conversion boundary is deliberately strict: a response whose groups do not
# cover every input word exactly once, in order, must fail rather than corrupt
# word-level timing. Several input words may become one caption token (e.g.
# "for point o ji pi e" -> "4.0 GPA"); that is allowed because the group records
# which input words it covers, so timing is taken from the first and last word.
def _validate_grouped_roman_response(
    payload: object,
    word_count: int,
) -> list[AlignedGroup]:
    if not isinstance(payload, dict):
        raise RomanUrduAlignmentError("Groq returned a non-object response")

    items = payload.get("groups")
    if not isinstance(items, list) or not items:
        raise RomanUrduAlignmentError("Groq response has no groups")

    groups: list[AlignedGroup] = []
    expected_start = 0
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            raise RomanUrduAlignmentError(
                f"Groq response contains an invalid group at position {index}"
            )

        text = item.get("text")
        start = item.get("source_start")
        end = item.get("source_end")

        if not isinstance(text, str) or not text.strip():
            raise RomanUrduAlignmentError(
                f"Groq response has empty text at group {index}"
            )
        if (
            not isinstance(start, int)
            or isinstance(start, bool)
            or not isinstance(end, int)
            or isinstance(end, bool)
        ):
            raise RomanUrduAlignmentError(
                f"Groq response has non-integer indices at group {index}"
            )
        if start != expected_start:
            raise RomanUrduAlignmentError(
                f"Group {index} starts at word {start} but word "
                f"{expected_start} was expected (gap or overlap)"
            )
        if end < start or end >= word_count:
            raise RomanUrduAlignmentError(
                f"Group {index} has invalid range {start}-{end} "
                f"for {word_count} words"
            )

        clean_text = " ".join(text.split())
        if _contains_non_latin_letters(clean_text):
            raise RomanUrduAlignmentError(
                f"Groq response contains Urdu script at group {index}"
            )

        groups.append(AlignedGroup(text=clean_text, start=start, end=end))
        expected_start = end + 1

    if expected_start != word_count:
        raise RomanUrduAlignmentError(
            f"Groups cover only the first {expected_start} of {word_count} words"
        )
    return groups


def _build_roman_response_schema(word_count: int) -> dict[str, Any]:
    return {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "groups": {
                "type": "array",
                "minItems": 1,
                "maxItems": word_count,
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "text": {"type": "string"},
                        "source_start": {"type": "integer"},
                        "source_end": {"type": "integer"},
                    },
                    "required": ["text", "source_start", "source_end"],
                },
            }
        },
        "required": ["groups"],
    }


def _get_groq_client() -> Any:
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        raise CaptionProcessingError(
            "GROQ_API_KEY is missing; Roman Urdu conversion is unavailable."
        )

    try:
        # Load the optional SDK dynamically so static analysis does not require
        # it to be installed in environments that do not use Roman Urdu.
        import importlib

        groq = importlib.import_module("groq")
    except ImportError as exc:
        raise CaptionProcessingError(
            "Groq SDK is not installed; Roman Urdu conversion is unavailable."
        ) from exc

    return groq.Groq(api_key=api_key, timeout=GROQ_TIMEOUT_SECONDS)


def _shift_groups(groups: list[AlignedGroup], offset: int) -> list[AlignedGroup]:
    return [
        AlignedGroup(text=g.text, start=g.start + offset, end=g.end + offset)
        for g in groups
    ]


def _convert_roman_chunk(
    client: Any,
    segment_text: str,
    urdu_words: list[str],
    context_text: str | None,
) -> list[AlignedGroup]:
    """Convert one chunk (<= MAX_GROQ_WORDS_PER_REQUEST words) with retries.

    On an invalid response, the rejection reason is fed back to the model on
    the next attempt so the retry is informed instead of a blind re-roll.
    """
    word_count = len(urdu_words)
    response_format = {
        "type": "json_schema",
        "json_schema": {
            "name": "grouped_roman_urdu",
            "strict": True,
            "schema": _build_roman_response_schema(word_count),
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
                    "words": [
                        {"index": index, "word": word}
                        for index, word in enumerate(urdu_words)
                    ],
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
            return _validate_grouped_roman_response(parsed, word_count)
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
                            f"Return groups that cover all {word_count} input "
                            f"words (indices 0 to {word_count - 1}) in order, "
                            "each word covered exactly once, no gaps or overlaps."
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
) -> list[AlignedGroup]:
    """Return groups covering urdu_words; indices are relative to urdu_words."""
    if not urdu_words:
        return []

    if len(urdu_words) > MAX_GROQ_WORDS_PER_REQUEST:
        converted: list[AlignedGroup] = []
        for start in range(0, len(urdu_words), MAX_GROQ_WORDS_PER_REQUEST):
            end = min(start + MAX_GROQ_WORDS_PER_REQUEST, len(urdu_words))
            context_start = max(0, start - GROQ_CONTEXT_WORDS)
            context_end = min(len(urdu_words), end + GROQ_CONTEXT_WORDS)
            context = " ".join(urdu_words[context_start:context_end])
            sub_groups = _request_aligned_roman_urdu(
                " ".join(urdu_words[start:end]),
                urdu_words[start:end],
                context_text=context,
            )
            converted.extend(_shift_groups(sub_groups, start))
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
        left_groups = _request_aligned_roman_urdu(
            " ".join(left), left, context_text=context
        )
        right_groups = _request_aligned_roman_urdu(
            " ".join(right), right, context_text=context
        )
        return [*left_groups, *_shift_groups(right_groups, midpoint)]


def convert_urdu_to_roman(urdu_text: str) -> str:
    words = urdu_text.split()
    if not words:
        return ""
    groups = _request_aligned_roman_urdu(urdu_text, words)
    return " ".join(group.text for group in groups)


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

    if language in (CaptionLanguage.URDU, CaptionLanguage.ENGLISH):
        logger.info(
            "Caption language route selected: %s; Groq skipped",
            language.value,
        )
        return text

    logger.info("Caption language route selected: Roman Urdu; using Groq")
    return convert_urdu_to_roman(text)


def transliterate_caption_words(
    segment_text: str,
    words: tuple[CaptionWord, ...],
) -> tuple[str, tuple[CaptionWord, ...]]:
    if not words:
        return "", ()

    groups = _request_aligned_roman_urdu(
        segment_text,
        [word.word for word in words],
    )
    if not groups or groups[0].start != 0 or groups[-1].end != len(words) - 1:
        raise CaptionProcessingError(
            "Roman Urdu conversion did not cover all transcript words"
        )

    # A group may span several ASR words (e.g. "4.0 GPA"); its timing runs from
    # the first covered word's start to the last covered word's end.
    roman_words = tuple(
        CaptionWord(
            word=group.text,
            start=words[group.start].start,
            end=words[group.end].end,
        )
        for group in groups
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


@dataclass(frozen=True)
class DeepgramConfiguration:
    model: str
    language: str
    code_switching_supported: bool


_LATIN_LETTER = re.compile(r"[A-Za-z\u00C0-\u024F]")
# From the first to the last Latin letter/digit, so surrounding punctuation survives.
_LATIN_CORE = re.compile(
    r"[A-Za-z0-9\u00C0-\u024F](?:.*[A-Za-z0-9\u00C0-\u024F])?", re.DOTALL
)


def _has_latin_letters(value: str) -> bool:
    return bool(_LATIN_LETTER.search(value))


def _is_urdu_script(value: str) -> bool:
    letters = [character for character in value if character.isalpha()]
    return bool(letters) and all(
        unicodedata.name(character, "").startswith("ARABIC") for character in letters
    )


def _request_urdu_script(
    client: Any,
    context: str,
    pending: dict[int, str],
) -> dict[int, str]:
    """Ask Groq once and return only the items that are valid Urdu script."""
    response = client.chat.completions.create(
        model=GROQ_MODEL,
        temperature=GROQ_TEMPERATURE,
        max_completion_tokens=GROQ_MAX_COMPLETION_TOKENS,
        response_format={
            "type": "json_schema",
            "json_schema": {
                "name": "urdu_script_words",
                "strict": True,
                "schema": {
                    "type": "object",
                    "additionalProperties": False,
                    "properties": {
                        "items": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "additionalProperties": False,
                                "properties": {
                                    "index": {"type": "integer"},
                                    "text": {"type": "string"},
                                },
                                "required": ["index", "text"],
                            },
                        }
                    },
                    "required": ["items"],
                },
            },
        },
        messages=[
            {"role": "system", "content": URDU_SCRIPT_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": json.dumps(
                    {
                        "context": context,
                        "words": [
                            {"index": index, "word": word}
                            for index, word in pending.items()
                        ],
                    },
                    ensure_ascii=False,
                ),
            },
        ],
        **(
            {"reasoning_effort": GROQ_REASONING_EFFORT}
            if GROQ_REASONING_EFFORT
            else {}
        ),
    )
    payload = json.loads(response.choices[0].message.content)
    valid: dict[int, str] = {}
    for item in payload["items"]:
        index, text = item["index"], " ".join(item["text"].split())
        if index in pending and _is_urdu_script(text):
            valid[index] = text
    return valid


def _latin_words_to_urdu_script(words: list[str]) -> dict[int, str]:
    """Map the index of each Latin-script word to its Urdu-script spelling.

    Words that could not be converted are left out, so a Groq outage never costs
    the user the whole transcript: those words simply stay as Deepgram wrote them.
    """
    if not any(_has_latin_letters(word) for word in words):
        return {}

    try:
        client = _get_groq_client()
    except CaptionProcessingError as exc:
        logger.error("English words were left in Latin script: %s", exc)
        return {}

    converted: dict[int, str] = {}
    for start in range(0, len(words), URDU_SCRIPT_WORDS_PER_REQUEST):
        end = min(start + URDU_SCRIPT_WORDS_PER_REQUEST, len(words))
        pending = {
            index: _LATIN_CORE.search(words[index]).group(0)
            for index in range(start, end)
            if _has_latin_letters(words[index])
        }
        context = " ".join(
            words[max(0, start - GROQ_CONTEXT_WORDS) : end + GROQ_CONTEXT_WORDS]
        )
        for attempt in range(1, URDU_SCRIPT_MAX_ATTEMPTS + 1):
            if not pending:
                break
            try:
                valid = _request_urdu_script(client, context, pending)
            except Exception as exc:
                logger.warning(
                    "Groq Urdu script attempt %d/%d failed: %s: %s",
                    attempt,
                    URDU_SCRIPT_MAX_ATTEMPTS,
                    type(exc).__name__,
                    str(exc)[:300],
                )
                valid = {}
            converted.update(valid)
            pending = {
                index: word for index, word in pending.items() if index not in valid
            }
            if pending and attempt < URDU_SCRIPT_MAX_ATTEMPTS:
                time.sleep(2.0 * attempt)
        if pending:
            logger.error(
                "English words were left in Latin script: %s", list(pending.values())
            )
    return converted


def convert_segments_to_urdu_script(segments: list[RawSegment]) -> list[RawSegment]:
    """Write the English words of Urdu captions in Urdu script (no translation).

    The whole transcript is converted together so the model sees full sentences and
    spells a word the same way everywhere. One word stays one word, so word timing is
    untouched, and words already in Urdu script are never rewritten.
    """
    sources = [
        [word.word for word in segment.words] or segment.text.split()
        for segment in segments
    ]
    all_words = [word for source in sources for word in source]
    converted = _latin_words_to_urdu_script(all_words)
    logger.info(
        "Urdu script pass finished: latin_words=%d converted=%d",
        sum(_has_latin_letters(word) for word in all_words),
        len(converted),
    )

    result: list[RawSegment] = []
    offset = 0
    for segment, source in zip(segments, sources):
        local = {
            index: converted[offset + index]
            for index in range(len(source))
            if offset + index in converted
        }
        offset += len(source)
        result.append(_apply_urdu_script(segment, source, local))
    return result


def _apply_urdu_script(
    segment: RawSegment,
    source: list[str],
    converted: dict[int, str],
) -> RawSegment:
    if not converted:
        return segment
    tokens = segment.text.split()

    def apply(original: str, index: int) -> str:
        if index not in converted:
            return original
        return _LATIN_CORE.sub(lambda _match: converted[index], original, count=1)

    words = tuple(
        replace(word, word=apply(word.word, index))
        for index, word in enumerate(segment.words)
    )
    # Keep the punctuated transcript when it lines up with the timed words.
    if len(tokens) == len(source) and all(
        _has_latin_letters(token) == _has_latin_letters(word)
        for token, word in zip(tokens, source)
    ):
        text = " ".join(apply(token, index) for index, token in enumerate(tokens))
    else:
        text = " ".join(word.word for word in words)
    return replace(segment, text=text, words=words)


def select_deepgram_configuration(
    speaking_language: SpeakingLanguage | str,
    configured_model: str | None,
) -> DeepgramConfiguration:
    """Resolve the supported Deepgram request for a frontend language choice."""
    try:
        selected_language = SpeakingLanguage(speaking_language)
    except ValueError as exc:
        raise CaptionProcessingError(
            f"Unsupported speaking language: {speaking_language}"
        ) from exc

    model = (configured_model or "nova-3").strip()
    if model not in {"nova-3", "nova-3-general"}:
        logger.warning(
            "Configured Deepgram model=%s is not used for Urdu; selecting "
            "official Nova-3 model instead",
            model,
        )
        model = "nova-3"

    if selected_language is SpeakingLanguage.URDU:
        return DeepgramConfiguration(
            model=model,
            language="ur",
            code_switching_supported=False,
        )
    if selected_language is SpeakingLanguage.ENGLISH:
        return DeepgramConfiguration(
            model=model,
            language="en",
            code_switching_supported=False,
        )

    # Deepgram documents Urdu on Nova-3 as monolingual. Its multilingual
    # code-switching language set does not include Urdu, so language=multi
    # would not be an officially supported Urdu-English configuration.
    return DeepgramConfiguration(
        model=model,
        language="ur",
        code_switching_supported=False,
    )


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
        timeout_seconds: float | None = None,
    ) -> None:
        settings = get_settings()
        self.api_key = api_key or settings.deepgram_api_key
        self.model = model or settings.deepgram_model or "nova-3"

        if not self.api_key:
            raise CaptionProcessingError(
                "Deepgram API key is missing. Set DEEPGRAM_API_KEY in environment variables."
            )

        self.timeout_seconds = (
            timeout_seconds
            if timeout_seconds is not None
            else settings.deepgram_timeout_seconds
        )
        if self.timeout_seconds <= 0 or not math.isfinite(self.timeout_seconds):
            raise CaptionProcessingError(
                "Deepgram timeout must be a finite value greater than zero seconds."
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
            from deepgram import DeepgramClient  # type: ignore[reportMissingImports]
        except ImportError as exc:
            logger.exception("deepgram-sdk is not installed")
            raise CaptionProcessingError(
                "Deepgram SDK is not installed in the environment."
            ) from exc

        try:
            client = DeepgramClient(
                api_key=self.api_key,
                timeout=self.timeout_seconds,
            )

            with open(audio_path, "rb") as audio_file:
                buffer_data = audio_file.read()

            if check_cancelled and check_cancelled():
                raise CaptionCancelledError("Job cancelled before sending to Deepgram")

            configuration = select_deepgram_configuration(
                selected_language,
                self.model,
            )
            logger.info(
                "Sending audio to Deepgram API model=%s language=%s "
                "speaking_language=%s code_switching_supported=%s bytes=%d",
                configuration.model,
                configuration.language,
                selected_language.value,
                configuration.code_switching_supported,
                len(buffer_data),
            )
            if selected_language is SpeakingLanguage.URDU_ENGLISH_MIX:
                logger.warning(
                    "Deepgram does not document Urdu in its multilingual "
                    "code-switching language set; using supported Urdu "
                    "recognition and preserving returned English tokens"
                )

            response = _deepgram_transcribe_file(
                client,
                buffer_data,
                configuration.model,
                configuration.language,
            )

        except CaptionCancelledError:
            raise
        except Exception as exc:
            logger.exception("Deepgram API request failed")
            error_text = str(exc)
            if (
                "INSUFFICIENT_PERMISSIONS" in error_text
                or "403" in error_text
                or "Project does not have access to the requested model" in error_text
            ):
                raise CaptionProcessingError(
                    "Deepgram project is not authorized to use the configured "
                    "Nova-3 model. Enable Nova-3 for this project or use a key "
                    "from a project with Nova-3 access; the request was not retried."
                ) from exc
            raise CaptionProcessingError(
                f"Deepgram transcription request failed: {error_text}"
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

            logger.info(
                "Deepgram utterance statistics: utterances=%d total_words=%d",
                len(segments_to_process),
                sum(len(item[3]) for item in segments_to_process),
            )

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
    caption_language: CaptionLanguage | str | None = None,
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

        logger.info(
            "Caption script route: method=%s caption_language=%s",
            method,
            caption_language,
        )
        if method == "direct" and caption_language == CaptionLanguage.URDU:
            collected_segments = convert_segments_to_urdu_script(collected_segments)

        return validate_segments(collected_segments, duration)