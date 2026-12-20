from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Sequence

from app.services.font_metrics import shaped_text_width_px

_REPOSITORY_ROOT = Path(__file__).resolve().parents[3]
_TEMPLATE_CONFIGS: dict[str, dict[str, Any]] = json.loads(
    (_REPOSITORY_ROOT / "shared" / "caption_templates.json").read_text(
        encoding="utf-8"
    )
)
NOUN_POP_CONFIG = _TEMPLATE_CONFIGS["noun_pop"]


@dataclass(frozen=True)
class FittedCaptionLine:
    text: str
    scale_x: float


def _text_width(
    text: str,
    family: str,
    font_size_px: float,
    *,
    direction: str,
    script: str,
    language: str,
    font_dirs: Sequence[Path],
) -> float:
    return shaped_text_width_px(
        text,
        family,
        font_size_px,
        direction=direction,
        script=script,
        language=language,
        font_dirs=font_dirs,
    )


def wrap_and_fit_caption(
    text: str,
    family: str,
    font_size_px: float,
    max_width_px: float,
    *,
    direction: str,
    script: str,
    language: str,
    font_dirs: Sequence[Path] = (),
) -> list[FittedCaptionLine]:
    """Wrap at word boundaries, then horizontally fit any unbreakable word."""
    words = text.split()
    if not words:
        return []

    lines: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        width = _text_width(
            candidate,
            family,
            font_size_px,
            direction=direction,
            script=script,
            language=language,
            font_dirs=font_dirs,
        )
        if current and width > max_width_px:
            lines.append(current)
            current = word
        else:
            current = candidate
    if current:
        lines.append(current)

    fitted: list[FittedCaptionLine] = []
    for line in lines:
        width = _text_width(
            line,
            family,
            font_size_px,
            direction=direction,
            script=script,
            language=language,
            font_dirs=font_dirs,
        )
        fitted.append(
            FittedCaptionLine(
                text=line,
                scale_x=min(1.0, max_width_px / width) if width > 0 else 1.0,
            )
        )
    return fitted
