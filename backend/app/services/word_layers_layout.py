"""Timing rules of the Word Layers template.

One Urdu line stays on screen while the matching Roman Urdu words change behind it.
The editor preview applies the same rules in
frontend/src/components/caption-editor/wordLayers.ts. Keep both in sync with
backend/tests/fixtures/word_layers_golden.json.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Sequence

from app.services.noun_pop_layout import _TEMPLATE_CONFIGS

WORD_LAYERS_CONFIG = _TEMPLATE_CONFIGS["word_layers"]

# Punctuation around a word is not drawn in the oversized layer: "karo!" -> "karo".
_EDGE_PUNCTUATION = re.compile(r"^[\W_]+|[\W_]+$")


@dataclass(frozen=True)
class TimedText:
    text: str
    start: float
    end: float


def roman_keywords(roman_text: str | None) -> list[str]:
    tokens = (_EDGE_PUNCTUATION.sub("", token) for token in (roman_text or "").split())
    return [token for token in tokens if token]


def _token_starts(
    tokens: Sequence[str],
    word_starts: Sequence[float],
    start: float,
    end: float,
) -> list[float]:
    """Start time of every token.

    Equal token and word counts use the real word timestamps. Otherwise the caption's
    time is shared between the tokens in proportion to their length.
    """
    if len(tokens) == len(word_starts):
        return [start, *(min(max(value, start), end) for value in word_starts[1:])]
    total = sum(len(token) for token in tokens)
    starts: list[float] = []
    used = 0
    for token in tokens:
        starts.append(start + (end - start) * used / total)
        used += len(token)
    return starts


def _until_next(texts: Sequence[str], starts: Sequence[float], end: float) -> list[TimedText]:
    ends = [*starts[1:], end]
    return [TimedText(text, begin, stop) for text, begin, stop in zip(texts, starts, ends)]


def keyword_timeline(
    roman_text: str | None,
    word_starts: Sequence[float],
    start: float,
    end: float,
) -> list[TimedText]:
    """Roman words, each visible until the next one replaces it."""
    tokens = roman_keywords(roman_text)
    if not tokens:
        return []
    return _until_next(tokens, _token_starts(tokens, word_starts, start, end), end)


def urdu_timeline(
    urdu_text: str | None,
    word_starts: Sequence[float],
    start: float,
    end: float,
    words_per_page: int,
) -> list[TimedText]:
    """Urdu lines of at most ``words_per_page`` words, without gaps between them."""
    tokens = (urdu_text or "").split()
    if not tokens:
        return []
    starts = _token_starts(tokens, word_starts, start, end)
    size = max(1, words_per_page)
    offsets = range(0, len(tokens), size)
    return _until_next(
        [" ".join(tokens[offset : offset + size]) for offset in offsets],
        [starts[offset] for offset in offsets],
        end,
    )
