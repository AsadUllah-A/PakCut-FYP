"""Normalisation of user-edited caption timelines.

Pydantic (``app.schemas.caption``) already guarantees the *shape* of each
caption and the per-caption invariants (end > start, words inside their
caption, words in order). This module adds the rules that need the whole list
and produces the exact structure that is stored in
``caption_timeline_edits.segments``.

Deliberate non-rule: overlapping captions are NOT rejected here. Overlap is a
UX invariant that the editor enforces while the user drags; it is not a data
integrity problem, and rejecting it server-side would make an unrelated,
pre-existing quirk in the AI output block every save.
"""

from __future__ import annotations

from typing import Any, Sequence

from app.schemas.caption import TIMELINE_MAX_TOTAL_WORDS, TimelineSegmentEdit

# Times are stored with millisecond precision (matches the editor).
TIMELINE_TIME_PRECISION = 3

# Probed duration and the editor's media duration can differ by rounding.
TIMELINE_DURATION_SLACK_SECONDS = 1.0


class CaptionTimelineValidationError(ValueError):
    """The submitted timeline is structurally valid but not storable."""


def build_timeline_segments(
    captions: Sequence[TimelineSegmentEdit],
    *,
    max_end_seconds: float | None = None,
) -> list[dict[str, Any]]:
    """Validate cross-caption rules and return the storage representation.

    Returns a list sorted by ``(start, end)`` of plain dicts::

        {"id", "start", "end", "text", "words": [{"id", "word", "start", "end"}]}
    """
    total_words = sum(len(caption.words) for caption in captions)
    if total_words > TIMELINE_MAX_TOTAL_WORDS:
        raise CaptionTimelineValidationError(
            f"Too many words in the timeline ({total_words}); "
            f"the limit is {TIMELINE_MAX_TOTAL_WORDS}"
        )

    seen_ids: set[str] = set()
    segments: list[dict[str, Any]] = []

    for caption in captions:
        if caption.id in seen_ids:
            raise CaptionTimelineValidationError(
                f"Duplicate caption id '{caption.id}'"
            )
        seen_ids.add(caption.id)

        start = round(caption.start, TIMELINE_TIME_PRECISION)
        end = round(caption.end, TIMELINE_TIME_PRECISION)
        if end <= start:
            raise CaptionTimelineValidationError(
                f"Caption '{caption.id}' is too short after rounding to milliseconds"
            )

        if (
            max_end_seconds is not None
            and end > max_end_seconds + TIMELINE_DURATION_SLACK_SECONDS
        ):
            raise CaptionTimelineValidationError(
                f"Caption '{caption.id}' ends at {end:.3f}s, past the "
                f"{max_end_seconds:.0f}s caption duration limit"
            )

        words: list[dict[str, Any]] = []
        for word in caption.words:
            # Pydantic allows a tiny tolerance; snap words fully inside their
            # caption so stored data never needs a tolerance again.
            word_start = min(max(round(word.start, TIMELINE_TIME_PRECISION), start), end)
            word_end = min(max(round(word.end, TIMELINE_TIME_PRECISION), start), end)
            if word_end <= word_start:
                raise CaptionTimelineValidationError(
                    f"Caption '{caption.id}': word '{word.id}' has no duration "
                    "inside its caption"
                )
            word_data: dict[str, Any] = {
                "id": word.id,
                "word": word.word.strip(),
                "start": word_start,
                "end": word_end,
                "line_break_before": word.line_break_before,
                "line_break_after": word.line_break_after,
            }
            for field in ("font_family", "font_weight", "text_size", "color"):
                value = getattr(word, field)
                if value is not None:
                    word_data[field] = value
            if word.font_asset_id is not None:
                word_data["font_asset_id"] = str(word.font_asset_id)
            words.append(word_data)

        segment_data: dict[str, Any] = {
            "id": caption.id,
            "start": start,
            "end": end,
            "text": caption.text.strip(),
            "words": words,
        }
        for field in (
            "emphasis_source",
            "emphasis_removed",
            "emphasis_anchor_word_id",
            "emphasis_anchor_time",
        ):
            value = getattr(caption, field)
            if value is not None:
                segment_data[field] = value
        if caption.enriched_from == caption.text.strip():
            segment_data.update(
                {
                    "roman_text": caption.roman_text,
                    "urdu_text": caption.urdu_text,
                    "emphasis": caption.emphasis,
                    "enriched_from": caption.text.strip(),
                }
            )
        elif caption.emphasis_source == "user" or caption.emphasis_removed:
            segment_data["emphasis"] = caption.emphasis
        segments.append(segment_data)

    segments.sort(key=lambda item: (item["start"], item["end"]))
    return segments