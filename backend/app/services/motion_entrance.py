"""Per-word entrance animation for motion layouts (export side).

Contract shared with the editor preview: frontend/.../caption-editor/captionMotionAnimations.ts
Keep ``_ENTRANCES`` and ``resolve_entrance`` in sync with ``ENTRANCES`` / ``resolveMotionEntrance``
there (tests/test_motion_entrance.py and captionMotionAnimations_test.mjs pin the same values).

Units: ``dx`` / ``dy`` are the START offset as a fraction of the word's placed height
(positive = right / down); the word travels from that offset to its final placement.
``scale`` is the start scale multiplier, ``rotation`` the start rotation added to the final one.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Literal

Direction = Literal["ltr", "rtl"]

# Scale / rotation use ASS \t acceleration 0.5 (ease-out); translation is linear (\move has no accel).
SCALE_ACCEL = 0.5
MIN_ENTRANCE_MS = 40


@dataclass(frozen=True)
class EntranceSpec:
    dx: float = 0.0
    dy: float = 0.0
    scale: float = 1.0
    rotation: float = 0.0
    fade_ms: int = 0
    duration_ms: int = 0

    @property
    def translates(self) -> bool:
        return self.dx != 0.0 or self.dy != 0.0

    @property
    def is_noop(self) -> bool:
        return (
            not self.translates
            and self.scale == 1.0
            and self.rotation == 0.0
            and self.fade_ms <= 0
        )

    def without_translation(self) -> "EntranceSpec":
        return replace(self, dx=0.0, dy=0.0)


@dataclass(frozen=True)
class EntranceTiming:
    fade_ms: int
    duration_ms: int


_ENTRANCES: dict[str, EntranceSpec] = {
    "line": EntranceSpec(dy=0.35, fade_ms=140, duration_ms=200),
    "zig-zag": EntranceSpec(dx=1.2, fade_ms=120, duration_ms=220),
    "steps": EntranceSpec(dx=-0.8, dy=-0.8, fade_ms=120, duration_ms=220),
    "stack": EntranceSpec(dy=-1.1, fade_ms=120, duration_ms=200),
    "scatter": EntranceSpec(scale=0.5, rotation=12.0, fade_ms=120, duration_ms=220),
    "wave": EntranceSpec(dy=0.9, fade_ms=120, duration_ms=240),
    "arc": EntranceSpec(dy=0.4, scale=0.6, fade_ms=120, duration_ms=220),
    "tilted": EntranceSpec(dx=-0.9, dy=0.6, fade_ms=120, duration_ms=220),
    "pyramid": EntranceSpec(scale=0.3, fade_ms=100, duration_ms=200),
    "big-small": EntranceSpec(scale=0.4, fade_ms=80, duration_ms=180),
    "edges": EntranceSpec(dy=1.6, fade_ms=120, duration_ms=240),
    "cascade": EntranceSpec(dx=-0.9, dy=-0.9, fade_ms=120, duration_ms=220),
    "circle": EntranceSpec(scale=0.4, rotation=-35.0, fade_ms=120, duration_ms=260),
}


def resolve_entrance(
    layout_id: str | None,
    index: int,
    count: int,
    direction: Direction,
) -> EntranceSpec | None:
    """Entrance of word ``index`` (of ``count``) in a chunk, or None when the layout has none."""
    base = _ENTRANCES.get(layout_id or "")
    if base is None:
        return None

    dx, dy, rotation = base.dx, base.dy, base.rotation
    if layout_id == "zig-zag":
        dx = base.dx if index % 2 == 0 else -base.dx
    elif layout_id == "scatter":
        rotation = base.rotation if index % 2 == 0 else -base.rotation
    elif layout_id == "edges":
        # Same split as edgesPlacements: first ceil(count / 2) words sit on the top edge.
        in_top_row = index < (count + 1) // 2
        dy = -base.dy if in_top_row else base.dy

    if direction == "rtl":
        dx = -dx
        rotation = -rotation
    return replace(base, dx=dx, dy=dy, rotation=rotation)


def entrance_timing(spec: EntranceSpec, word_span_ms: float) -> EntranceTiming:
    """Clamp to the word's own window so the animation never gets cut by the next event."""
    span = max(MIN_ENTRANCE_MS, int(word_span_ms))
    return EntranceTiming(
        fade_ms=min(spec.fade_ms, span),
        duration_ms=max(MIN_ENTRANCE_MS, min(spec.duration_ms, span)),
    )


# ---------------------------------------------------------------------------
# ASS tag generation
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class WordEntrance:
    """A resolved entrance for one word event: spec + clamped timing + pixel offsets."""

    spec: EntranceSpec
    timing: EntranceTiming
    dx_px: float
    dy_px: float

    def without_translation(self) -> "WordEntrance":
        return replace(self, spec=self.spec.without_translation(), dx_px=0.0, dy_px=0.0)


def build_word_entrance(
    spec: EntranceSpec | None,
    word_span_ms: float,
    placed_height_px: float,
) -> WordEntrance | None:
    if spec is None or spec.is_noop:
        return None
    return WordEntrance(
        spec=spec,
        timing=entrance_timing(spec, word_span_ms),
        dx_px=spec.dx * placed_height_px,
        dy_px=spec.dy * placed_height_px,
    )


def _num(value: float) -> str:
    text = f"{value:.2f}".rstrip("0").rstrip(".")
    return "0" if text in {"", "-0"} else text


def position_tag(entrance: WordEntrance, x: float, y: float) -> str:
    """``\\move`` from the offset start to (x, y); plain ``\\pos`` when the word does not travel."""
    if not entrance.spec.translates:
        return f"\\pos({_num(x)},{_num(y)})"
    return (
        f"\\move({_num(x + entrance.dx_px)},{_num(y + entrance.dy_px)},"
        f"{_num(x)},{_num(y)},0,{entrance.timing.duration_ms})"
    )


def fade_tag(entrance: WordEntrance) -> str:
    return f"\\fad({entrance.timing.fade_ms},0)" if entrance.timing.fade_ms > 0 else ""


def scale_rotation_tags(
    entrance: WordEntrance,
    final_scale: float,
    final_rotation: float,
) -> str:
    """Start values + one ``\\t`` to the final scale / rotation (replaces the static tags)."""
    spec = entrance.spec
    animates_scale = spec.scale != 1.0
    animates_rotation = spec.rotation != 0.0
    start_scale = final_scale * spec.scale
    start_rotation = final_rotation + spec.rotation

    start: list[str] = []
    target: list[str] = []
    if animates_scale or final_scale != 1:
        start.append(f"\\fscx{_num(start_scale * 100)}\\fscy{_num(start_scale * 100)}")
    if animates_scale:
        target.append(f"\\fscx{_num(final_scale * 100)}\\fscy{_num(final_scale * 100)}")
    if animates_rotation or final_rotation:
        start.append(f"\\frz{_num(start_rotation)}")
    if animates_rotation:
        target.append(f"\\frz{_num(final_rotation)}")

    tween = (
        f"\\t(0,{entrance.timing.duration_ms},{SCALE_ACCEL},{''.join(target)})"
        if target
        else ""
    )
    return "".join(start) + tween