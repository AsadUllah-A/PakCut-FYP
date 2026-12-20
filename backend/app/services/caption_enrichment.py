from __future__ import annotations

import json
import logging
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any, Sequence

from app.services.caption_service import (
    GROQ_MAX_COMPLETION_TOKENS,
    GROQ_MODEL,
    GROQ_TEMPERATURE,
    _get_groq_client,
)

logger = logging.getLogger(__name__)

ENRICHMENT_BATCH_SIZE = 20
ENRICHMENT_MAX_ATTEMPTS = 3
ENRICHMENT_MAX_RETRY_DELAY_SECONDS = 30.0
_URDU_LETTER = re.compile(r"[\u0600-\u06ff]")

_ENRICHMENT_SYSTEM_PROMPT = """\
You enrich captions for a Pakistani video caption template.
For each supplied caption id, return:
- roman: the complete caption in natural Roman Urdu, retaining meaning and wording.
- urdu: the complete caption in Urdu script, retaining meaning and wording.
- emphasis: exactly one noun copied as a whole word from roman, or null if there
  is no noun. Prefer a brand/product, then a food/object, then a place/person,
  then another noun. Never choose a verb or adjective.

If input text is already Roman Urdu or Latin-script text, copy it unchanged into
roman. Translate or transliterate only to create the other script. Preserve
names, brands, numbers, and English words. Do not add, remove, summarize, or
correct caption content. Return every supplied id exactly once and no others.
"""

_ENRICHMENT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "captions": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    "id": {"type": "string"},
                    "roman": {"type": "string", "minLength": 1},
                    "urdu": {"type": "string", "minLength": 1},
                    "emphasis": {"type": ["string", "null"]},
                },
                "required": ["id", "roman", "urdu", "emphasis"],
            },
        }
    },
    "required": ["captions"],
}


class CaptionEnrichmentError(RuntimeError):
    """Raised when a caption enrichment response cannot be safely applied."""


@dataclass(frozen=True)
class CaptionEnrichmentInput:
    id: str
    text: str


@dataclass(frozen=True)
class EnrichedCaption:
    id: str
    source_text: str
    roman_text: str
    urdu_text: str
    emphasis: str | None


def _is_roman_or_latin(text: str) -> bool:
    return not _URDU_LETTER.search(text)


def _retry_after_seconds(exc: Exception) -> float:
    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", None) or getattr(exc, "headers", None) or {}
    retry_after = headers.get("retry-after") or headers.get("Retry-After")
    if retry_after is None:
        delay = 1.0
    else:
        try:
            delay = float(retry_after)
        except (TypeError, ValueError):
            try:
                retry_at = parsedate_to_datetime(str(retry_after))
                if retry_at.tzinfo is None:
                    retry_at = retry_at.replace(tzinfo=timezone.utc)
                delay = (retry_at - datetime.now(timezone.utc)).total_seconds()
            except (TypeError, ValueError, OverflowError):
                delay = 1.0
    return min(ENRICHMENT_MAX_RETRY_DELAY_SECONDS, max(0.0, delay))


def _status_code(exc: Exception) -> int | None:
    response = getattr(exc, "response", None)
    value = getattr(exc, "status_code", None) or getattr(response, "status_code", None)
    try:
        return int(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def emphasis_is_whole_word(text: str, word: str) -> bool:
    return any(part.casefold() == word.casefold() for part in re.findall(r"\w+", text))


def validate_enrichment_response(
    payload: Any,
    requested: Sequence[CaptionEnrichmentInput],
) -> list[EnrichedCaption]:
    if not isinstance(payload, dict) or set(payload) != {"captions"}:
        raise CaptionEnrichmentError("Groq returned an invalid enrichment object")
    items = payload["captions"]
    if not isinstance(items, list):
        raise CaptionEnrichmentError("Groq returned an invalid captions list")

    requested_by_id = {item.id: item for item in requested}
    if len(requested_by_id) != len(requested):
        raise CaptionEnrichmentError("Enrichment input contains duplicate caption ids")

    seen: set[str] = set()
    enriched: list[EnrichedCaption] = []
    for item in items:
        if not isinstance(item, dict) or set(item) != {
            "id",
            "roman",
            "urdu",
            "emphasis",
        }:
            raise CaptionEnrichmentError("Groq returned a malformed caption")
        caption_id = item["id"]
        if not isinstance(caption_id, str) or caption_id not in requested_by_id:
            raise CaptionEnrichmentError("Groq returned an unexpected caption id")
        if caption_id in seen:
            raise CaptionEnrichmentError("Groq returned a caption id more than once")
        seen.add(caption_id)

        roman = item["roman"]
        urdu = item["urdu"]
        emphasis = item["emphasis"]
        if not isinstance(roman, str) or not roman.strip():
            raise CaptionEnrichmentError("Groq returned empty Roman Urdu")
        if not isinstance(urdu, str) or not urdu.strip():
            raise CaptionEnrichmentError("Groq returned empty Urdu")
        if emphasis is not None and (
            not isinstance(emphasis, str)
            or not emphasis.strip()
            or not emphasis_is_whole_word(roman, emphasis)
        ):
            emphasis = None

        source = requested_by_id[caption_id].text
        if _is_roman_or_latin(source):
            roman = source
        enriched.append(
            EnrichedCaption(
                id=caption_id,
                source_text=source,
                roman_text=roman.strip(),
                urdu_text=urdu.strip(),
                emphasis=emphasis.strip() if isinstance(emphasis, str) else None,
            )
        )

    if seen != set(requested_by_id):
        raise CaptionEnrichmentError("Groq did not return every requested caption id")
    return enriched


def _enrich_batch(
    client: Any,
    captions: Sequence[CaptionEnrichmentInput],
) -> list[EnrichedCaption]:
    messages = [
        {"role": "system", "content": _ENRICHMENT_SYSTEM_PROMPT},
        {
            "role": "user",
            "content": json.dumps(
                [{"id": item.id, "text": item.text} for item in captions],
                ensure_ascii=False,
            ),
        },
    ]
    response_format = {
        "type": "json_schema",
        "json_schema": {
            "name": "caption_enrichment",
            "strict": True,
            "schema": _ENRICHMENT_SCHEMA,
        },
    }

    for attempt in range(1, ENRICHMENT_MAX_ATTEMPTS + 1):
        try:
            response = client.chat.completions.create(
                model=GROQ_MODEL,
                temperature=GROQ_TEMPERATURE,
                max_completion_tokens=GROQ_MAX_COMPLETION_TOKENS,
                response_format=response_format,
                messages=messages,
            )
            content = response.choices[0].message.content
            if not isinstance(content, str) or not content.strip():
                raise CaptionEnrichmentError("Groq returned an empty enrichment response")
            try:
                payload = json.loads(content)
            except json.JSONDecodeError as exc:
                raise CaptionEnrichmentError("Groq returned invalid enrichment JSON") from exc
            return validate_enrichment_response(payload, captions)
        except CaptionEnrichmentError:
            raise
        except Exception as exc:
            if _status_code(exc) != 429 or attempt >= ENRICHMENT_MAX_ATTEMPTS:
                raise CaptionEnrichmentError(
                    f"Groq caption enrichment request failed: {type(exc).__name__}"
                ) from exc
            delay = _retry_after_seconds(exc)
            logger.warning(
                "Groq enrichment rate limited; retry %d/%d after %.2f seconds",
                attempt,
                ENRICHMENT_MAX_ATTEMPTS - 1,
                delay,
            )
            time.sleep(delay)

    raise CaptionEnrichmentError("Groq caption enrichment exhausted its retries")


def enrich_captions(
    captions: Sequence[CaptionEnrichmentInput],
) -> list[EnrichedCaption]:
    """Enrich captions in bounded batches without changing their source text."""
    if not captions:
        return []
    client = _get_groq_client()
    results: list[EnrichedCaption] = []
    for start in range(0, len(captions), ENRICHMENT_BATCH_SIZE):
        results.extend(
            _enrich_batch(client, captions[start : start + ENRICHMENT_BATCH_SIZE])
        )
    return results
