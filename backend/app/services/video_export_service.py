from __future__ import annotations

import json
import hashlib
import logging
import math
import os
import re
import shutil
import subprocess
import tempfile
import threading
import unicodedata
from pathlib import Path
from typing import Callable, Iterable, Sequence

from app.schemas.video import (
    CaptionExportStyle,
    ExportCaptionSegment,
    ExportCaptionWord,
    ExportSettings,
)
from app.services.font_metrics import (
    cell_centre_ratio,
    cell_height_ratio,
    font_face_names,
    libass_centre_shift_px,
    libass_font_size,
    resolve_font_face,
    shaped_text_width_px,
    supports_urdu,
)
from app.services.motion_entrance import (
    WordEntrance,
    build_word_entrance,
    fade_tag as entrance_fade_tag,
    position_tag as entrance_position_tag,
    resolve_entrance,
    scale_rotation_tags,
)
from app.services.noun_pop_layout import NOUN_POP_CONFIG, wrap_and_fit_caption
from app.services.word_layers_layout import (
    WORD_LAYERS_CONFIG,
    keyword_timeline,
    urdu_timeline,
)

logger = logging.getLogger(__name__)

_HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
_SAFE_FONT_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,127}$")
_FONT_NAMES = {
    "sans-serif": "Arial",
    "serif": "Times New Roman",
    "monospace": "Courier New",
    "'Courier New', Courier, monospace": "Courier New",
    # Not installable/redistributable on the export server: use the packaged look-alikes so
    # older saved styles still export instead of failing with "font unavailable".
    "Impact": "Anton",
    "Georgia": "Merriweather",
    "Anton": "Anton",
    "Noto Sans Arabic": "Noto Sans Arabic",
    "Noto Nastaliq Urdu": "Noto Nastaliq Urdu",
    "Gulzar": "Gulzar",
    "IBM Plex Sans Arabic": "IBM Plex Sans Arabic",
    "Harmattan": "Harmattan",
    "Scheherazade New": "Scheherazade New",
    "Lateef": "Lateef",
    "Lalezar": "Lalezar",
    "Rakkas": "Rakkas",
    "Roboto": "Roboto",
    "Open Sans": "Open Sans",
    "Lato": "Lato",
    "Montserrat": "Montserrat",
    "Poppins": "Poppins",
    "Oswald": "Oswald",
    "Raleway": "Raleway",
    "Nunito": "Nunito",
    "Inter": "Inter",
    "Ubuntu": "Ubuntu",
    "Merriweather": "Merriweather",
    "Playfair Display": "Playfair Display",
    "Bebas Neue": "Bebas Neue",
    "Barlow": "Barlow",
    "Rubik": "Rubik",
    "Work Sans": "Work Sans",
    "DM Sans": "DM Sans",
    "Archivo": "Archivo",
    "Fira Sans": "Fira Sans",
    "Source Sans 3": "Source Sans 3",
    "Dancing Script": "Dancing Script",
    "Pacifico": "Pacifico",
    "Lobster": "Lobster",
    "Abril Fatface": "Abril Fatface",
}
_PACKAGED_FONTS_DIR = Path(__file__).resolve().parents[2] / "fonts"


class VideoExportError(RuntimeError):
    """Raised when a captioned video cannot be rendered."""


_RTL_DEFAULT_FONT = "Noto Sans Arabic"
# Always drawn with Noto Sans Arabic in right-to-left captions, whatever the server has installed.
_RTL_SWAPPED_FONTS = frozenset({"sans-serif", "Arial", "Arial Bold", "Arial Black"})
_TIMING_EPSILON = 0.001
_METALLIC_GRADIENT_STOPS = (
    "#363c42",
    "#7d858d",
    "#e8ebee",
    "#ffffff",
    "#aeb5bc",
    "#f7f8f9",
    "#8a929a",
    "#dfe3e6",
    "#606870",
)
_METALLIC_GRADIENT_BANDS = 25
_RLM = "\u200f"
_LRM = "\u200e"
# ASS Style "Encoding" controls libass' base text direction. Measured with ffmpeg 6.1.1
# (libass + fribidi + harfbuzz): Encoding 0, 1 and 178 all laid Urdu words out
# left-to-right (RLM/RLE/RLI had no effect); only -1 (automatic) gave right-to-left order.
# The old value (1) is what reversed word order in exported videos.
_ASS_ENCODING_AUTO_BIDI = -1

# ---------------------------------------------------------------------------
# Caption layout contract (shared with the editor preview: captionLayout.ts)
#
#   * Persisted positions remain percentages for backward compatibility; ASS events convert
#     them to pixels on the rotation-corrected displayed-video frame before drawing.
#   * Font size / letter spacing / outline are authored in "reference pixels" of a
#     1080-pixel-high frame and scaled by frame_height / 1080.
#   * (x, y) is the centre of the caption block vertically; horizontally it is the
#     centre / left edge / right edge depending on text_align (ASS \an5 / \an4 / \an6).
#   * Lines break at ``words_per_line`` or a persisted per-word split boundary.
#   * Consecutive lines are ``line_height * font_px`` apart (CSS unitless line-height).
#     libass has no line-spacing control, so every line is its own Dialogue event.
#
# Keep these values in sync with frontend/.../caption-editor/captionLayout.ts and
# tests/fixtures/caption_layout_golden.json.
# ---------------------------------------------------------------------------
LAYOUT_REFERENCE_HEIGHT = 1080.0

# Padding of the caption background box, in em of the caption font size (matches the editor).
BOX_PADDING_EM = 0.09

# Fonts the editor offers that are not redistributable; fontconfig (and therefore libass)
# silently substitutes these metric-compatible faces on Linux. We resolve the substitution
# ourselves so the size calibration is computed from the font libass will really draw.
_METRIC_COMPATIBLE_FONTS = {
    "Arial": "Liberation Sans",
    "Arial Black": "Liberation Sans",
    "Times New Roman": "Liberation Serif",
    "Courier New": "Liberation Mono",
}


def layout_scale(frame_height: float) -> float:
    """Factor that converts reference pixels (1080-high frame) to real frame pixels."""
    return frame_height / LAYOUT_REFERENCE_HEIGHT


def _num(value: float) -> str:
    """Compact decimal for ASS override tags (no trailing zeros, never exponent notation)."""
    text = f"{value:.2f}".rstrip("0").rstrip(".")
    return "0" if text in {"", "-0"} else text


def _word_line_indices(
    words: Sequence[ExportCaptionWord],
    per_line: int,
    *,
    rtl: bool = False,
) -> list[list[int]]:
    """Split at configured line length and persisted per-word split boundaries."""
    step = max(1, per_line)
    lines: list[list[int]] = []

    def append_explicit_lines(indices: Sequence[int]) -> list[list[int]]:
        explicit_lines: list[list[int]] = []
        line: list[int] = []
        for index in indices:
            if line and (
                words[index].line_break_before
                or words[line[-1]].line_break_after
            ):
                explicit_lines.append(line)
                line = []
            line.append(index)
            if words[index].line_break_after:
                explicit_lines.append(line)
                line = []
        if line:
            explicit_lines.append(line)
        return explicit_lines

    for start in range(0, len(words), step):
        natural_indices = list(range(start, min(start + step, len(words))))
        isolated_indices = [
            index
            for index in natural_indices
            if words[index].line_break_before and words[index].line_break_after
        ]
        if isolated_indices:
            isolated_set = set(isolated_indices)
            remaining_indices = [
                index for index in natural_indices if index not in isolated_set
            ]
            remaining_lines = append_explicit_lines(remaining_indices)
            isolated_lines = [[index] for index in isolated_indices]
            lines.extend(
                isolated_lines + remaining_lines
                if rtl
                else remaining_lines + isolated_lines
            )
        else:
            lines.extend(append_explicit_lines(natural_indices))
    return lines


def _word_chunks(
    words: Sequence[ExportCaptionWord],
    words_per_page: int,
) -> Iterable[tuple[int, Sequence[ExportCaptionWord]]]:
    page_size = max(1, words_per_page)
    for start in range(0, len(words), page_size):
        yield start, words[start : start + page_size]


def _line_centres(pitches: Sequence[float]) -> list[float]:
    """Vertical centre of every line relative to the centre of the whole block.

    ``pitches`` are the line-box heights; the block is the stack of those boxes, exactly
    like stacked CSS line boxes, and is centred on zero.
    """
    total = sum(pitches)
    centres: list[float] = []
    cursor = -total / 2.0
    for pitch in pitches:
        centres.append(cursor + pitch / 2.0)
        cursor += pitch
    return centres


def _layout_emphasis(layout: str, index: int, count: int, weight: int) -> tuple[float, int, bool]:
    """(scale, weight, takes_emphasis_colour) of one word for the chosen word layout."""
    if layout == "center-pop" and index == count // 2:
        return 1.4, 900, True
    if layout == "first-pop" and index == 0:
        return 1.4, 900, True
    if layout == "last-pop" and index == count - 1:
        return 1.4, 900, True
    if layout == "alternate-color" and index == count // 2:
        return 1.2, 900, False
    if layout == "staggered":
        return (1.2, 900, False) if index % 2 == 0 else (0.85, weight, False)
    return 1.0, weight, False


def _word_px(word: ExportCaptionWord | None, style: CaptionExportStyle, scale_factor: float) -> float:
    """CSS-equivalent font size of a word in real frame pixels (before libass calibration)."""
    size = word.text_size if word is not None and word.text_size is not None else style.text_size
    return size * scale_factor


def _line_pitch(
    words: Sequence[ExportCaptionWord | None],
    layout_scales: Sequence[float],
    style: CaptionExportStyle,
    scale_factor: float,
) -> float:
    """Height of one line box: ``line_height`` times the tallest word on the line."""
    tallest = max(
        (_word_px(word, style, scale_factor) * scale for word, scale in zip(words, layout_scales)),
        default=style.text_size * scale_factor,
    )
    return style.line_height * tallest


def _installed_font_name(name: str, bold: bool, font_dirs: Sequence[Path] = ()) -> str:
    """Name to hand to libass: the requested font, or its metric-compatible stand-in."""
    if cell_height_ratio(name, bold=bold, font_dirs=font_dirs) is not None:
        return name
    base = name[: -len(" Bold")] if name.endswith(" Bold") else name
    substitute = _METRIC_COMPATIBLE_FONTS.get(base)
    if substitute and cell_height_ratio(substitute, bold=bold, font_dirs=font_dirs) is not None:
        return substitute
    return name


def _libass_font_size(
    css_px: float,
    family: str,
    *,
    bold: bool,
    font_dirs: Sequence[Path],
) -> float:
    try:
        return libass_font_size(css_px, family, bold=bold, font_dirs=font_dirs)
    except FileNotFoundError as exc:
        raise VideoExportError(str(exc)) from exc


def resolve_export_font_file(
    font_family: str,
    font_weight: int,
    font_dirs: Sequence[Path] | None = None,
) -> Path:
    """Return the exact face file selected for this style by the export renderer."""
    resolved_dirs = tuple(font_dirs) if font_dirs is not None else (_PACKAGED_FONTS_DIR,)
    bold = font_weight >= 600
    requested_name = _font_name(font_family, font_weight)
    resolved_name = _installed_font_name(requested_name, bold, resolved_dirs)
    face = resolve_font_face(
        resolved_name,
        bold=bold,
        font_dirs=resolved_dirs,
    )
    if face is None:
        raise VideoExportError(f"Required caption font is unavailable: {resolved_name}")
    return face.path


def prepare_fonts_dir(
    work_dir: Path,
    custom_fonts_dir: Path | None,
    font_specs: Sequence[tuple[str, int]] = (),
) -> Path | None:
    """One flat font directory holding the user's custom font *and* the packaged fonts.

    ffmpeg's ``fontsdir`` accepts a single directory. Passing only the custom font's directory
    hides every packaged font (per-word font overrides would silently fall back), and passing
    only the packaged directory hides the custom font. The same directory must be given to
    ``build_ass`` so size calibration reads the exact files libass loads.

    Returns ``None`` only when neither a custom font directory nor font specs are provided.
    """
    if (
        (custom_fonts_dir is None or not custom_fonts_dir.is_dir())
        and not font_specs
    ):
        return None
    merged = work_dir / "fonts-merged"
    merged.mkdir(parents=True, exist_ok=True)

    def place(source: Path) -> None:
        target = merged / source.name
        if target.exists():
            return  # the custom font wins over a packaged font of the same file name
        try:
            os.link(source, target)
        except OSError:
            shutil.copy2(source, target)

    suffixes = {".ttf", ".otf", ".ttc", ".otc"}
    custom_family_names = frozenset()
    if custom_fonts_dir is not None and custom_fonts_dir.is_dir():
        custom_family_names = frozenset(
            name
            for source in custom_fonts_dir.rglob("*")
            if source.is_file() and source.suffix.lower() in suffixes
            for name in font_face_names(source)
        )
    source_dirs = (
        ((custom_fonts_dir,) if custom_fonts_dir is not None and custom_fonts_dir.is_dir() else ())
        + (_PACKAGED_FONTS_DIR,)
    )
    for source_dir in source_dirs:
        if not source_dir.is_dir():
            continue
        for source in sorted(source_dir.rglob("*")):
            if not source.is_file() or source.suffix.lower() not in suffixes:
                continue
            if (
                source_dir == _PACKAGED_FONTS_DIR
                and custom_family_names.intersection(font_face_names(source))
            ):
                continue
            place(source)

    for family, weight in dict.fromkeys(font_specs):
        font_search_dirs = (
            (custom_fonts_dir, merged)
            if custom_fonts_dir is not None and custom_fonts_dir.is_dir()
            else (merged,)
        )
        source = resolve_export_font_file(family, weight, font_dirs=font_search_dirs)
        if source.parent.resolve() == merged.resolve():
            continue
        target = merged / source.name
        if target.exists() and not target.samefile(source):
            digest = hashlib.sha256(source.read_bytes()).hexdigest()[:12]
            target = merged / f"{source.stem}-{digest}{source.suffix}"
        if not target.exists():
            shutil.copy2(source, target)
    return merged


def _is_rtl_text(value: str) -> bool:
    return any("\u0590" <= char <= "\u08ff" for char in value)


def _direction_mark(is_rtl: bool) -> str:
    """Zero-width strong character that pins a line's base direction."""
    return _RLM if is_rtl else _LRM


def _caption_direction(style: CaptionExportStyle, text: str) -> str:
    if style.caption_direction in {"ltr", "rtl"}:
        return style.caption_direction
    return "rtl" if _is_rtl_text(text) else "ltr"


def _ass_time(seconds: float) -> str:
    seconds = max(0.0, seconds)
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    remaining = seconds % 60
    return f"{hours}:{minutes:02d}:{remaining:05.2f}"


def _ass_color(value: str) -> str:
    if not _HEX_COLOR.fullmatch(value):
        raise VideoExportError("Caption color is invalid")
    red, green, blue = value[1:3], value[3:5], value[5:7]
    return f"&H{blue}{green}{red}&"


def _ass_color_with_alpha(value: str, alpha: int) -> str:
    color = _ass_color(value)
    return f"&H{alpha:02X}{color[2:]}"


def _metallic_gradient_colors() -> list[str]:
    colors: list[str] = []
    for band in range(_METALLIC_GRADIENT_BANDS):
        position = band / (_METALLIC_GRADIENT_BANDS - 1) * (len(_METALLIC_GRADIENT_STOPS) - 1)
        stop = min(int(position), len(_METALLIC_GRADIENT_STOPS) - 2)
        amount = position - stop
        start = _METALLIC_GRADIENT_STOPS[stop]
        end = _METALLIC_GRADIENT_STOPS[stop + 1]
        channels = [
            round(
                int(start[offset : offset + 2], 16) * (1 - amount)
                + int(end[offset : offset + 2], 16) * amount
            )
            for offset in (1, 3, 5)
        ]
        colors.append("#" + "".join(f"{channel:02x}" for channel in channels))
    return colors


def _replace_ass_primary_color(text: str, color: str) -> str:
    ass_color = _ass_color(color)
    return re.sub(
        r"\\1c&H[0-9a-fA-F]{6}&",
        lambda _: r"\1c" + ass_color,
        text,
    )


def _ass_text(value: str) -> str:
    return value.replace("\\", r"\\").replace("{", r"\{").replace("}", r"\}").replace("\r", "").replace("\n", r"\N")


def _display_text(value: str, text_case: str) -> str:
    if text_case == "uppercase":
        return value.upper()
    if text_case == "lowercase":
        return value.lower()
    return value


def _font_name(font_family: str, font_weight: int) -> str:
    base_name = _FONT_NAMES.get(font_family)
    if base_name is None:
        base_name = font_family if _SAFE_FONT_NAME.fullmatch(font_family) else "Arial"
    if font_weight >= 800 and base_name == "Arial":
        return "Arial Black"
    if font_weight >= 600 and base_name in {"Arial", "Times New Roman", "Courier New"}:
        return f"{base_name} Bold"
    return base_name


def _urdu_safe_font_family(
    font_family: str,
    font_weight: int,
    font_dirs: Sequence[Path],
) -> str:
    """The requested family, or Noto Sans Arabic when it cannot draw Urdu.

    Without this, libass borrows missing letters from whatever font the server has. Those
    letters can be empty boxes, and their widths differ from what the editor measured, so
    neighbouring words overlap. Keep in sync with captionLayout.ts.
    """
    bold = font_weight >= 600
    name = _installed_font_name(_font_name(font_family, font_weight), bold, font_dirs)
    if font_family not in _RTL_SWAPPED_FONTS and supports_urdu(
        name, bold=bold, font_dirs=font_dirs
    ):
        return font_family
    return _RTL_DEFAULT_FONT


def _render_style(
    style: CaptionExportStyle,
    text: str,
    font_dirs: Sequence[Path] = (_PACKAGED_FONTS_DIR,),
) -> CaptionExportStyle:
    if _caption_direction(style, text) != "rtl":
        return style
    family = _urdu_safe_font_family(style.font_family, style.font_weight, font_dirs)
    if family == style.font_family:
        return style
    return style.model_copy(update={"font_family": family})


def _alignment(text_align: str) -> int:
    return {"left": 4, "center": 5, "right": 6}.get(text_align, 5)


def _get_transition_override(transition: str | None, x: float, y: float, video_width: int, video_height: int, is_entry_frame: bool) -> str:
    """Generates ASS override tags for enter transition effects only on initial chunk entry frame."""
    if not transition or transition in {"None", "Cut"}:
        return ""

    if transition == "Fade":
        return r"\fad(150,0)" if is_entry_frame else ""

    if transition == "Pop":
        return r"\fscx60\fscy60\t(0,120,\fscx115\fscy115)\t(120,200,\fscx100\fscy100)" if is_entry_frame else ""

    if transition == "Zoom":
        return r"\fscx30\fscy30\t(0,180,\fscx100\fscy100)" if is_entry_frame else ""

    if transition == "Focus":
        return r"\blur12\t(0,180,\blur0)" if is_entry_frame else ""

    if transition == "Scale":
        return r"\fscy0\t(0,180,\fscy100)" if is_entry_frame else ""

    if transition == "Bounce":
        return r"\fscx75\fscy75\t(0,100,\fscx110\fscy110)\t(100,220,\fscx100\fscy100)" if is_entry_frame else ""

    if transition == "Word Pop":
        return r"\fscx70\fscy70\t(0,120,\fscx100\fscy100)" if is_entry_frame else ""

    if transition == "Slide L/R":
        if is_entry_frame:
            start_x = max(0.0, x - int(video_width * 0.15))
            return f"\\move({_num(start_x)},{_num(y)},{_num(x)},{_num(y)},0,180)"
        return ""

    if transition == "Slide U/D":
        if is_entry_frame:
            start_y = min(float(video_height), y + int(video_height * 0.08))
            return f"\\move({_num(x)},{_num(start_y)},{_num(x)},{_num(y)},0,180)"
        return ""

    return ""


def _format_word_text(
    word: ExportCaptionWord,
    is_active: bool,
    word_index: int,
    word_count: int,
    style: CaptionExportStyle,
    scale_factor: float,
    hide_if_custom_moved: bool = False,
    shadow_only: bool = False,
    font_dirs: Sequence[Path] = (),
    motion_scale: float = 1.0,
    rotation: float = 0.0,
    entrance: WordEntrance | None = None,
) -> str:
    """Formats individual word with exact font, size, and highlight colors matched to Frontend UI."""
    has_custom_pos = word.position_x is not None and word.position_y is not None
    displayed_word = _ass_text(_display_text(word.word, style.text_case))

    if hide_if_custom_moved and has_custom_pos:
        return r"{\1a&HFF&\2a&HFF&\3a&HFF&\4a&HFF&}" + displayed_word

    text = displayed_word
    f_family = word.font_family or style.font_family
    f_weight = word.font_weight if word.font_weight is not None else style.font_weight
    if word.font_family and _is_rtl_text(word.word):
        f_family = _urdu_safe_font_family(f_family, f_weight, font_dirs)
    base_size = word.text_size if word.text_size is not None else style.text_size

    if word.color:
        color = _ass_color(word.color)
    else:
        if style.word_layout == "alternate-color" and word_index % 2 == 1:
            color = _ass_color(style.emphasis_color)
        elif style.word_layout == "staggered" and word_index % 2 == 0:
            color = _ass_color(style.emphasis_color)
        else:
            color = _ass_color(style.emphasis_color if is_active else style.primary_color)

    visual_scale, visual_weight, takes_emphasis_colour = _layout_emphasis(
        style.word_layout, word_index, word_count, f_weight
    )
    if takes_emphasis_colour:
        color = _ass_color(word.color or style.emphasis_color)

    bold = -1 if visual_weight >= 600 else 0
    f_name = _installed_font_name(_font_name(f_family, f_weight), bold == -1, font_dirs)
    # CSS font-size is an em-size; libass \fs is the font's cell height. Convert so the glyphs
    # match the editor preview (see font_metrics).
    t_size = _libass_font_size(
        base_size * scale_factor,
        f_name,
        bold=bold == -1,
        font_dirs=font_dirs,
    )
    combined_scale = visual_scale * motion_scale
    scale_percent = combined_scale * 100
    scale_value = (
        f"{scale_percent:.0f}"
        if math.isclose(scale_percent, round(scale_percent), abs_tol=1e-9)
        else f"{scale_percent:.2f}"
    )
    scale_tag = f"\\fscx{scale_value}\\fscy{scale_value}" if combined_scale != 1 else ""
    rotation_tag = f"\\frz{rotation:.2f}" if rotation else ""
    if entrance is not None:
        # Start values + \t tween to the final scale / rotation replace the static tags.
        scale_tag = scale_rotation_tags(entrance, combined_scale, rotation)
        rotation_tag = ""
    if shadow_only:
        shadow_color = _ass_color(style.shadow_color)
        blur_tag = f"\\blur{style.shadow_blur:.2f}" if style.shadow_blur > 0 else ""
        override = (
            f"\\fn{f_name}\\fs{t_size:.2f}\\b{bold}\\1c{shadow_color}"
            f"\\1a&H00&\\3a&HFF&\\4a&HFF&{scale_tag}{rotation_tag}{blur_tag}"
        )
    else:
        color_tag = (
            ""
            if style.metallic_effect and word.color is None
            else f"\\1c{color}"
        )
        override = (
            f"\\fn{f_name}\\fs{t_size:.2f}\\b{bold}{color_tag}"
            f"\\1a&H00&{scale_tag}{rotation_tag}"
        )
    return f"{{{override}}}{text}"


def _dialogue(
    start: float,
    end: float,
    text: str,
    style: CaptionExportStyle,
    color: str,
    video_width: int,
    video_height: int,
    position_x: float | None = None,
    position_y: float | None = None,
    transition: str | None = None,
    is_entry_frame: bool = False,
    shadow_only: bool = False,
    font_dirs: Sequence[Path] = (),
    y_offset: float = 0.0,
    x_offset_pixels: float = 0.0,
    clip: tuple[int, int, int, int] | None = None,
    layer: int | None = None,
    entrance: WordEntrance | None = None,
) -> str:
    """One Dialogue event.

    ``y_offset`` (frame pixels) moves the event vertically from the caption's anchor so a
    multi-line block can be laid out line by line with the editor's line height.
    """
    alignment = _alignment(style.text_align)

    requested_x = style.caption_position_x if position_x is None else position_x
    requested_y = style.caption_position_y if position_y is None else position_y

    bold = -1 if style.font_weight >= 600 else 0
    font_name = _installed_font_name(
        _font_name(style.font_family, style.font_weight), bold == -1, font_dirs
    )

    scale_factor = layout_scale(video_height)
    font_size = _libass_font_size(
        style.text_size * scale_factor,
        font_name,
        bold=bold == -1,
        font_dirs=font_dirs,
    )

    x_percent = max(0.0, min(100.0, requested_x))
    y_percent = max(0.0, min(100.0, requested_y))

    # Sub-pixel precision: rounding each line to whole pixels would let line spacing drift.
    x = round((x_percent / 100.0) * video_width + x_offset_pixels, 2)
    y = round((y_percent / 100.0) * video_height + y_offset, 2)
    letter_spacing = style.letter_spacing * scale_factor

    transition_tag = _get_transition_override(transition, x, y, video_width, video_height, is_entry_frame)
    entrance_pos_tag = ""
    entrance_fade = ""
    if entrance is not None:
        # Per-word motion entrance replaces the chunk-level enter transition for this event.
        entrance_pos_tag = entrance_position_tag(entrance, x, y)
        entrance_fade = entrance_fade_tag(entrance)
        transition_tag = entrance_fade
    
    # \move tag strictly used without \pos tag during entrance frame
    if entrance_pos_tag:
        pos_tag = entrance_pos_tag
    elif r"\move(" in transition_tag:
        pos_tag = ""
    else:
        pos_tag = f"\\pos({_num(x)},{_num(y)})"

    background_alpha = round(255 * (1 - style.background_opacity / 100))
    has_box = style.background_opacity > 0
    # Keep in sync with the editor preview (page.tsx: BOX_PADDING_EM).
    box_padding = BOX_PADDING_EM * style.text_size * scale_factor
    if shadow_only:
        shadow_layer = 0 if layer is None else layer
        override = (
            f"{{\\an{alignment}{pos_tag}{entrance_fade}\\fn{font_name}\\fs{font_size:.2f}"
            f"\\fsp{letter_spacing:.2f}\\b{bold}\\1c{_ass_color(style.shadow_color)}"
            f"\\1a&H00&\\3a&HFF&\\4a&HFF&\\shad2.00\\blur{style.shadow_blur:.2f}}}"
        )
        return f"Dialogue: {shadow_layer},{_ass_time(start)},{_ass_time(end)},Default,,0,0,0,,{override}{text}"
    foreground_layer = 1 if layer is None else layer
    clip_tag = f"\\clip({clip[0]},{clip[1]},{clip[2]},{clip[3]})" if clip else ""
    if has_box:
        # BorderStyle 3 (set in the Style line) paints an opaque box in the *outline* colour,
        # so the box colour, opacity and padding are carried by \3c / \3a / \bord.
        edge_tag = (
            f"\\3c{_ass_color(style.background_color)}\\3a&H{background_alpha:02X}&"
            f"\\bord{box_padding:.2f}\\4a&HFF&"
        )
    else:
        edge_tag = (
            f"\\3c{_ass_color(style.outline_color)}\\bord{style.outline_width:.2f}"
            "\\4a&HFF&"
        )
    override = (
        f"{{\\an{alignment}{pos_tag}{transition_tag}{clip_tag}\\fn{font_name}"
        f"\\fs{font_size:.2f}\\fsp{letter_spacing:.2f}\\b{bold}\\1c{color}"
        f"{edge_tag}\\shad0.00\\blur0}}"
    )
    return f"Dialogue: {foreground_layer},{_ass_time(start)},{_ass_time(end)},Default,,0,0,0,,{override}{text}"


def _line_events(
    start: float,
    end: float,
    line_texts: Sequence[str],
    line_pitches: Sequence[float],
    style: CaptionExportStyle,
    primary: str,
    video_width: int,
    video_height: int,
    position_x: float | None,
    position_y: float | None,
    *,
    transition: str | None,
    is_entry_frame: bool,
    shadow_lines: Sequence[str] | None,
    font_dirs: Sequence[Path],
    metallic_effect: bool = False,
    entrance: WordEntrance | None = None,
) -> list[str]:
    """Dialogue events for one caption block: every line is its own event.

    Line ``i`` sits ``line_height * font_px`` below line ``i - 1`` and the stack is centred on
    the caption's (x, y) anchor - the same box model the editor preview uses.
    """
    events: list[str] = []
    offsets = _line_centres(line_pitches)
    # The metallic gradient is drawn through static \clip bands, so the glyphs must not travel
    # under them: metallic text keeps the fade / scale / rotation but not the slide.
    effective_entrance = (
        entrance.without_translation() if entrance is not None and metallic_effect else entrance
    )
    for index, text in enumerate(line_texts):
        if shadow_lines is not None:
            events.append(
                _dialogue(
                    start,
                    end,
                    shadow_lines[index],
                    style,
                    primary,
                    video_width,
                    video_height,
                    position_x,
                    position_y,
                    shadow_only=True,
                    font_dirs=font_dirs,
                    entrance=effective_entrance,
                    y_offset=offsets[index],
                )
            )
        if metallic_effect:
            dark_text = _replace_ass_primary_color(text, "#30363c")
            extrusion_color = _ass_color("#30363c")
            for offset in (1, 2, 3):
                events.append(
                    _dialogue(
                        start,
                        end,
                        dark_text,
                        style,
                        extrusion_color,
                        video_width,
                        video_height,
                        position_x,
                        position_y,
                        transition=transition,
                        is_entry_frame=is_entry_frame,
                        font_dirs=font_dirs,
                        entrance=effective_entrance,
                        y_offset=offsets[index] + offset,
                        x_offset_pixels=offset,
                        layer=1,
                    )
                )
            requested_y = style.caption_position_y if position_y is None else position_y
            line_center = requested_y / 100.0 * video_height + offsets[index]
            line_height = max(1.0, line_pitches[index])
            clip_top = max(0, math.floor(line_center - line_height / 2))
            clip_bottom = min(video_height, math.ceil(line_center + line_height / 2))
            if clip_bottom <= clip_top:
                clip_bottom = min(video_height, clip_top + 1)
            for band, band_color in enumerate(_metallic_gradient_colors()):
                band_top = clip_top + round((clip_bottom - clip_top) * band / _METALLIC_GRADIENT_BANDS)
                band_bottom = clip_top + round((clip_bottom - clip_top) * (band + 1) / _METALLIC_GRADIENT_BANDS)
                if band_bottom <= band_top:
                    continue
                events.append(
                    _dialogue(
                        start,
                        end,
                        text,
                        style,
                        _ass_color(band_color),
                        video_width,
                        video_height,
                        position_x,
                        position_y,
                        transition=transition,
                        is_entry_frame=is_entry_frame,
                        font_dirs=font_dirs,
                        entrance=effective_entrance,
                        y_offset=offsets[index],
                        clip=(0, band_top, video_width, band_bottom),
                        layer=2,
                    )
                )
            continue
        events.append(
            _dialogue(
                start,
                end,
                text,
                style,
                primary,
                video_width,
                video_height,
                position_x,
                position_y,
                transition=transition,
                is_entry_frame=is_entry_frame,
                font_dirs=font_dirs,
                entrance=effective_entrance,
                y_offset=offsets[index],
            )
        )
    return events


def _noun_pop_style(style: CaptionExportStyle) -> tuple[CaptionExportStyle, float]:
    size_ratio = (
        float(NOUN_POP_CONFIG["urdu_font_size_height_ratio"])
        * LAYOUT_REFERENCE_HEIGHT
        / float(NOUN_POP_CONFIG["default_text_size"])
    )
    reference_size = style.text_size * size_ratio
    configured_outline = (
        reference_size
        * float(NOUN_POP_CONFIG["urdu_outline_width_height_ratio"])
    )
    return (
        style.model_copy(
            update={
                "font_family": str(NOUN_POP_CONFIG["urdu_font_family"]),
                "font_weight": style.font_weight,
                "text_size": reference_size,
                "line_height": style.line_height,
                "emphasis_color": style.primary_color,
                "outline_color": style.outline_color
                or str(NOUN_POP_CONFIG["urdu_outline_color"]),
                "outline_width": style.outline_width or configured_outline,
                "caption_direction": "auto",
            }
        ),
        size_ratio,
    )


def _noun_pop_display_words(
    segment: ExportCaptionSegment,
    words: Sequence[ExportCaptionWord],
    size_ratio: float,
    style: CaptionExportStyle,
) -> list[ExportCaptionWord]:
    tokens = segment.urdu_text.strip().split() if segment.urdu_text else []
    aligned_tokens = tokens if len(tokens) == len(words) else []
    return [
        word.model_copy(
            update={
                "word": aligned_tokens[index] if aligned_tokens else word.word,
                "font_family": word.font_family or style.font_family,
                "font_weight": word.font_weight or style.font_weight,
                "text_size": (
                    word.text_size * size_ratio
                    if word.text_size is not None
                    else None
                ),
                "color": word.color or style.primary_color,
            }
        )
        for index, word in enumerate(words)
    ]


def _emphasis_anchor_index(
    segment: ExportCaptionSegment,
    words: Sequence[ExportCaptionWord] | None = None,
) -> int | None:
    if not segment.emphasis:
        return None
    timed_words = words if words is not None else segment.words
    if segment.emphasis_anchor_word_id:
        for index, word in enumerate(timed_words):
            if word.id == segment.emphasis_anchor_word_id:
                return index
    if segment.emphasis_anchor_time is not None:
        for index, word in enumerate(timed_words):
            if word.start <= segment.emphasis_anchor_time < word.end:
                return index
        if timed_words and math.isclose(
            segment.emphasis_anchor_time, timed_words[-1].end, abs_tol=_TIMING_EPSILON
        ):
            return len(timed_words) - 1
    if segment.emphasis_source == "user" or not segment.roman_text:
        return None
    target = segment.emphasis.casefold()
    direct_index = next(
        (
            index
            for index, word in enumerate(timed_words)
            if word.word.casefold() == target
        ),
        None,
    )
    if direct_index is not None:
        return direct_index
    roman_tokens = re.findall(r"[\w]+", segment.roman_text, flags=re.UNICODE)
    emphasis_index = next(
        (
            index
            for index, token in enumerate(roman_tokens)
            if token.casefold() == target
        ),
        None,
    )
    return (
        emphasis_index
        if emphasis_index is not None and len(roman_tokens) == len(timed_words)
        else None
    )


def _noun_pop_emphasis_event(
    segment: ExportCaptionSegment,
    chunk: Sequence[ExportCaptionWord],
    anchor_index: int | None,
    chunk_start: int,
    style: CaptionExportStyle,
    video_width: int,
    video_height: int,
    font_dirs: Sequence[Path],
) -> str | None:
    if (
        anchor_index is None
        or not chunk
        or not chunk_start <= anchor_index < chunk_start + len(chunk)
        or not segment.emphasis
        or segment.emphasis_removed
    ):
        return None

    text = segment.emphasis.upper()
    is_arabic = any(
        "ARABIC" in unicodedata.name(char, "")
        for char in segment.emphasis
        if char.isalpha()
    )
    family = "Noto Nastaliq Urdu" if is_arabic else "Anton"
    script = "Arab" if is_arabic else "Latn"
    language = "ur" if is_arabic else "en"
    direction = "rtl" if is_arabic else "ltr"
    scale = style.text_size / float(NOUN_POP_CONFIG["default_text_size"])
    reference_size = (
        float(NOUN_POP_CONFIG["keyword_font_size_height_ratio"])
        * LAYOUT_REFERENCE_HEIGHT
        * scale
    )
    keyword_size = video_height * (
        float(NOUN_POP_CONFIG["keyword_font_size_height_ratio"]) * scale
    )
    fitted = wrap_and_fit_caption(
        text,
        family,
        keyword_size,
        video_width * float(NOUN_POP_CONFIG["max_width_ratio"]),
        direction=direction,
        script=script,
        language=language,
        font_dirs=font_dirs,
    )[0]
    fitted_text = _ass_text(fitted.text)
    if fitted.scale_x < 1:
        fitted_text = f"{{\\fscx{fitted.scale_x * 100:.2f}}}{fitted_text}"

    group_x = (
        segment.noun_position_x
        if segment.noun_position_x is not None
        else float(NOUN_POP_CONFIG["urdu_position_x_percent"])
    )
    group_y = (
        segment.noun_position_y
        if segment.noun_position_y is not None
        else float(NOUN_POP_CONFIG["urdu_position_y_percent"])
    )
    keyword_style = CaptionExportStyle(
        font_family=family,
        font_weight=int(NOUN_POP_CONFIG["keyword_font_weight"]),
        text_size=reference_size,
        caption_position_x=group_x,
        caption_position_y=group_y,
        outline_width=0,
        background_opacity=0,
    )
    position_x = segment.emphasis_position_x
    if position_x is None:
        position_x = group_x + float(NOUN_POP_CONFIG["keyword_position_x_percent"]) - float(
            NOUN_POP_CONFIG["urdu_position_x_percent"]
        )
    position_y = segment.emphasis_position_y
    if position_y is None:
        position_y = group_y + float(NOUN_POP_CONFIG["keyword_position_y_percent"]) - float(
            NOUN_POP_CONFIG["urdu_position_y_percent"]
        )
    return _dialogue(
        chunk[0].start,
        chunk[-1].end,
        fitted_text,
        keyword_style,
        _ass_color(str(NOUN_POP_CONFIG["keyword_color"])),
        video_width,
        video_height,
        position_x=max(0.0, min(100.0, position_x)),
        position_y=max(0.0, min(100.0, position_y)),
        transition=style.active_transition,
        is_entry_frame=True,
        font_dirs=font_dirs,
        layer=0,
    )


def _word_layers_line(
    text: str,
    family: str,
    font_px: float,
    baseline_em: float,
    x_percent: float,
    y_percent: float,
    start: float,
    end: float,
    color: str,
    video_width: int,
    video_height: int,
    font_dirs: Sequence[Path],
    *,
    layer: int,
    text_prefix: str = "",
    style_update: dict | None = None,
    transition: str | None = None,
    shadow: bool = False,
    x_offset: float = 0.0,
) -> list[str]:
    """One centred line whose baseline sits ``baseline_em`` below the given point."""
    line_style = CaptionExportStyle(
        font_family=family,
        font_weight=400,
        text_size=font_px / layout_scale(video_height),
        text_align="center",
        outline_width=0,
        background_opacity=0,
    ).model_copy(update=style_update or {})
    try:
        centre_em = cell_centre_ratio(family, bold=False, font_dirs=font_dirs)
    except FileNotFoundError as exc:
        raise VideoExportError(str(exc)) from exc
    y_offset = (baseline_em - centre_em) * font_px

    def event(shadow_only: bool) -> str:
        return _dialogue(
            start,
            end,
            text_prefix + text,
            line_style,
            color,
            video_width,
            video_height,
            position_x=x_percent,
            position_y=y_percent,
            transition=transition,
            is_entry_frame=transition is not None,
            shadow_only=shadow_only,
            font_dirs=font_dirs,
            y_offset=y_offset,
            x_offset_pixels=x_offset,
            layer=layer,
        )

    return [event(True), event(False)] if shadow else [event(False)]


def _word_layers_events(
    segment: ExportCaptionSegment,
    style: CaptionExportStyle,
    video_width: int,
    video_height: int,
    font_dirs: Sequence[Path],
) -> list[str]:
    """Word Layers: a steady Urdu line over the Roman word being spoken."""
    config = WORD_LAYERS_CONFIG
    scale = style.text_size / float(config["default_text_size"])
    max_width = video_width * float(config["max_width_ratio"])
    word_starts = sorted(word.start for word in segment.words)

    urdu_x = segment.noun_position_x
    if urdu_x is None:
        urdu_x = float(config["urdu_position_x_percent"])
    urdu_y = segment.noun_position_y
    if urdu_y is None:
        urdu_y = float(config["urdu_position_y_percent"])
    keyword_x = segment.emphasis_position_x
    if keyword_x is None:
        keyword_x = (
            urdu_x
            + float(config["keyword_position_x_percent"])
            - float(config["urdu_position_x_percent"])
        )
    keyword_y = segment.emphasis_position_y
    if keyword_y is None:
        keyword_y = (
            urdu_y
            + float(config["keyword_position_y_percent"])
            - float(config["urdu_position_y_percent"])
        )

    events: list[str] = []
    opacity_tag = f"\\1a&H{round(255 * (1 - float(config['keyword_opacity']))):02X}&"
    for keyword in keyword_timeline(
        segment.roman_text, word_starts, segment.start, segment.end
    ):
        if keyword.end - keyword.start <= _TIMING_EPSILON:
            continue
        text = keyword.text.upper()
        is_arabic = any(
            "ARABIC" in unicodedata.name(char, "") for char in text if char.isalpha()
        )
        family = str(config["urdu_font_family" if is_arabic else "keyword_font_family"])
        font_px = video_height * float(config["keyword_font_size_height_ratio"]) * scale
        width = shaped_text_width_px(
            text,
            family,
            font_px,
            direction="rtl" if is_arabic else "ltr",
            script="Arab" if is_arabic else "Latn",
            language="ur" if is_arabic else "en",
            font_dirs=font_dirs,
        )
        squeeze = min(1.0, max_width / width) if width > 0 else 1.0
        events.extend(
            _word_layers_line(
                _ass_text(text),
                family,
                font_px,
                float(config["keyword_baseline_em"]),
                keyword_x,
                keyword_y,
                keyword.start,
                keyword.end,
                _ass_color(style.emphasis_color),
                video_width,
                video_height,
                font_dirs,
                layer=0,
                text_prefix=f"{{{opacity_tag}\\fscx{squeeze * 100:.2f}}}",
            )
        )

    urdu_family = str(config["urdu_font_family"])
    for page in urdu_timeline(
        segment.urdu_text,
        word_starts,
        segment.start,
        segment.end,
        style.words_per_page,
    ):
        if page.end - page.start <= _TIMING_EPSILON:
            continue
        font_px = video_height * float(config["urdu_font_size_height_ratio"]) * scale
        width = shaped_text_width_px(
            page.text,
            urdu_family,
            font_px,
            direction="rtl",
            script="Arab",
            language="ur",
            font_dirs=font_dirs,
        )
        if width > max_width:
            font_px *= max_width / width
        outline = (
            style.outline_width * layout_scale(video_height)
            if style.outline_width > 0
            else font_px * float(config["urdu_outline_width_height_ratio"])
        )
        events.extend(
            _word_layers_line(
                _direction_mark(True) + _ass_text(page.text),
                urdu_family,
                font_px,
                float(config["urdu_baseline_em"]),
                urdu_x,
                urdu_y,
                page.start,
                page.end,
                _ass_color(style.primary_color),
                video_width,
                video_height,
                font_dirs,
                layer=1,
                style_update={
                    "outline_color": style.outline_color,
                    "outline_width": outline,
                    "shadow_color": style.shadow_color,
                    "shadow_blur": style.shadow_blur,
                },
                transition=style.active_transition,
                shadow=style.text_shadow,
                x_offset=-libass_centre_shift_px(
                    page.text,
                    urdu_family,
                    font_px,
                    direction="rtl",
                    script="Arab",
                    language="ur",
                    font_dirs=font_dirs,
                ),
            )
        )
    return events


def build_ass(
    captions: Iterable[ExportCaptionSegment],
    style: CaptionExportStyle,
    video_width: int,
    video_height: int,
    font_dirs: Sequence[Path] | None = None,
    *,
    template_id: str | None = None,
) -> str:
    """Build the ASS script. ``video_width`` / ``video_height`` are the *displayed* frame size
    (after rotation), i.e. the size of the frames ffmpeg hands to the ``ass`` filter."""
    # Must match the fontsdir given to ffmpeg in render_captioned_video, otherwise the
    # size calibration is computed from a different font file than libass loads.
    resolved_font_dirs = tuple(font_dirs) if font_dirs is not None else (_PACKAGED_FONTS_DIR,)
    default_bold = -1 if style.font_weight >= 600 else 0
    default_font = _installed_font_name(
        _font_name(style.font_family, style.font_weight), default_bold == -1, resolved_font_dirs
    )
    scale_factor = layout_scale(video_height)
    default_font_size = _libass_font_size(
        style.text_size * scale_factor,
        default_font,
        bold=default_bold == -1,
        font_dirs=resolved_font_dirs,
    )
    default_primary = _ass_color(style.primary_color)
    default_outline = _ass_color(style.outline_color)
    default_background = _ass_color_with_alpha(
        style.background_color,
        round(255 * (1 - style.background_opacity / 100)),
    )
    default_shadow = 0
    border_style = 3 if style.background_opacity > 0 else 1

    active_transition = getattr(style, "active_transition", "Fade")

    lines = [
        "[Script Info]",
        "ScriptType: v4.00+",
        f"PlayResX: {video_width}",
        f"PlayResY: {video_height}",
        "WrapStyle: 2",
        "ScaledBorderAndShadow: yes",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Default,{default_font},{default_font_size:.2f},{default_primary},{default_primary},{default_outline},{default_background},{default_bold},0,0,0,100,100,{style.letter_spacing * scale_factor:.2f},0,{border_style},{style.outline_width * scale_factor:.2f},{default_shadow * scale_factor:.2f},{_alignment(style.text_align)},10,10,10,{_ASS_ENCODING_AUTO_BIDI}",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    primary = _ass_color(style.primary_color)

    ordered_captions = sorted(captions, key=lambda item: (item.start, item.end))
    for segment in ordered_captions:
        if not math.isfinite(segment.start) or not math.isfinite(segment.end) or segment.end <= segment.start:
            raise VideoExportError("Caption timing is invalid")

        if template_id == "word_layers":
            if not segment.urdu_text or segment.enriched_from != segment.text:
                raise VideoExportError(
                    "Word Layers captions must be fully enriched for their current text."
                )
            lines.extend(
                _word_layers_events(
                    segment, style, video_width, video_height, resolved_font_dirs
                )
            )
            continue

        is_noun_pop = template_id == "noun_pop"
        if is_noun_pop and (
            not segment.urdu_text or segment.enriched_from != segment.text
        ):
            raise VideoExportError(
                "Noun Pop captions must be fully enriched for their current text."
            )
        noun_pop_size_ratio = 1.0
        if is_noun_pop:
            segment_style, noun_pop_size_ratio = _noun_pop_style(style)
        else:
            segment_style = _render_style(style, segment.text, resolved_font_dirs)
            if not segment_style.metallic_effect:
                segment_style = segment_style.model_copy(
                    update={"outline_width": segment_style.outline_width * scale_factor}
                )
        words = []
        for word in segment.words:
            if (
                not math.isfinite(word.start)
                or not math.isfinite(word.end)
                or word.end <= word.start
                or word.start < segment.start - _TIMING_EPSILON
                or word.end > segment.end + _TIMING_EPSILON
                or not word.word.strip()
            ):
                raise VideoExportError("Caption word timing is invalid")
            words.append(word)
        words.sort(key=lambda item: (item.start, item.end))

        if is_noun_pop:
            if not words:
                raise VideoExportError(
                    "Noun Pop requires timestamped caption words for chunking."
                )
            words = _noun_pop_display_words(
                segment,
                words,
                noun_pop_size_ratio,
                segment_style,
            )
        if style.motion_layout is not None:
            for word in words:
                placement = (
                    word.layout_x_px,
                    word.layout_y_px,
                    word.layout_rotation,
                    word.layout_scale,
                    word.layout_width_px,
                    word.layout_height_px,
                )
                if any(value is None for value in placement):
                    raise VideoExportError(
                        "Motion layout requires a complete placement for every caption word."
                    )
                x, y, rotation, _, width, height = placement
                if any(value is None for value in (x, y, rotation, width, height)):
                    raise VideoExportError(
                        "Motion layout requires a complete placement for every caption word."
                    )
                x, y, rotation, width, height = (
                    float(x),
                    float(y),
                    float(rotation),
                    float(width),
                    float(height),
                )
                radians = math.radians(rotation)
                rotated_width = abs(width * math.cos(radians)) + abs(height * math.sin(radians))
                rotated_height = abs(width * math.sin(radians)) + abs(height * math.cos(radians))
                safe_inset_x = video_width * style.motion_safe_inset_ratio
                safe_inset_y = video_height * style.motion_safe_inset_ratio
                if (
                    x - rotated_width / 2 < safe_inset_x
                    or x + rotated_width / 2 > video_width - safe_inset_x
                    or y - rotated_height / 2 < safe_inset_y
                    or y + rotated_height / 2 > video_height - safe_inset_y
                ):
                    raise VideoExportError(
                        "Motion placement lies outside the video safe area."
                    )
        emphasis_anchor_index = (
            _emphasis_anchor_index(segment, words) if is_noun_pop else None
        )

        if words:
            for chunk_start, chunk in _word_chunks(
                words, segment_style.words_per_page
            ):
                if is_noun_pop:
                    emphasis_event = _noun_pop_emphasis_event(
                        segment,
                        chunk,
                        emphasis_anchor_index,
                        chunk_start,
                        segment_style,
                        video_width,
                        video_height,
                        resolved_font_dirs,
                    )
                    if emphasis_event:
                        lines.append(emphasis_event)
                is_rtl = _caption_direction(
                    segment_style, " ".join(w.word for w in chunk)
                ) == "rtl"
                line_indices = _word_line_indices(
                    chunk, segment_style.words_per_line, rtl=is_rtl
                )
                layout_scales = [
                    _layout_emphasis(segment_style.word_layout, index, len(chunk), segment_style.font_weight)[0]
                    for index in range(len(chunk))
                ]
                line_pitches = [
                    _line_pitch(
                        [chunk[index] for index in line],
                        [layout_scales[index] for index in line],
                        segment_style,
                        scale_factor,
                    )
                    for line in line_indices
                ]
                line_mark = _direction_mark(is_rtl)

                if style.motion_layout is not None:
                    motion_style = segment_style.model_copy(
                        update={"text_align": "center"}
                    )
                    motion_direction = "rtl" if is_rtl else "ltr"
                    for active_index, active_word in enumerate(chunk):
                        # Words build up as they are spoken and stay until the chunk ends, so
                        # only the words spoken so far are drawn in this event window.
                        for word_index, word in enumerate(chunk[: active_index + 1]):
                            is_new_word = word_index == active_index
                            if any(
                                value is None
                                for value in (
                                    word.layout_x_px,
                                    word.layout_y_px,
                                    word.layout_scale,
                                    word.layout_rotation,
                                    word.layout_height_px,
                                )
                            ):
                                raise VideoExportError(
                                    "Motion layout requires a complete placement for every caption word."
                                )
                            entrance = None
                            if is_new_word:
                                entrance = build_word_entrance(
                                    resolve_entrance(
                                        style.motion_layout,
                                        word_index,
                                        len(chunk),
                                        motion_direction,
                                    ),
                                    (active_word.end - active_word.start) * 1000.0,
                                    float(word.layout_height_px),
                                )
                            # Layouts without an entrance keep the Transitions-tab animation.
                            legacy_entry = is_new_word and (
                                active_index == 0 or active_transition == "Word Pop"
                            )
                            position_x = float(word.layout_x_px) / video_width * 100
                            position_y = float(word.layout_y_px) / video_height * 100
                            text = _format_word_text(
                                word,
                                word_index == active_index,
                                word_index,
                                len(chunk),
                                segment_style,
                                scale_factor,
                                font_dirs=resolved_font_dirs,
                                motion_scale=float(word.layout_scale),
                                rotation=float(word.layout_rotation),
                                entrance=entrance,
                            )
                            shadow_text = (
                                _format_word_text(
                                    word,
                                    word_index == active_index,
                                    word_index,
                                    len(chunk),
                                    segment_style,
                                    scale_factor,
                                    shadow_only=True,
                                    font_dirs=resolved_font_dirs,
                                    motion_scale=float(word.layout_scale),
                                    rotation=float(word.layout_rotation),
                                    entrance=entrance,
                                )
                                if segment_style.text_shadow
                                else None
                            )
                            lines.extend(
                                _line_events(
                                    active_word.start,
                                    active_word.end,
                                    [line_mark + text],
                                    [float(word.layout_height_px)],
                                    motion_style,
                                    primary,
                                    video_width,
                                    video_height,
                                    position_x,
                                    position_y,
                                    transition=active_transition if entrance is None else None,
                                    is_entry_frame=legacy_entry and entrance is None,
                                    entrance=entrance,
                                    shadow_lines=(
                                        [line_mark + shadow_text]
                                        if shadow_text is not None
                                        else None
                                    ),
                                    font_dirs=resolved_font_dirs,
                                    metallic_effect=segment_style.metallic_effect,
                                )
                            )
                    continue

                for active_index, active_word in enumerate(chunk):
                    highlighted = [
                        _format_word_text(
                            w,
                            index == active_index,
                            index,
                            len(chunk),
                            segment_style,
                            scale_factor,
                            hide_if_custom_moved=True,
                            font_dirs=resolved_font_dirs,
                        )
                        for index, w in enumerate(chunk)
                    ]
                    line_texts = [
                        line_mark + " ".join(highlighted[index] for index in line)
                        for line in line_indices
                    ]
                    shadow_lines = None
                    if segment_style.text_shadow:
                        shadow_words = [
                            _format_word_text(
                                w,
                                index == active_index,
                                index,
                                len(chunk),
                                segment_style,
                                scale_factor,
                                hide_if_custom_moved=True,
                                shadow_only=True,
                                font_dirs=resolved_font_dirs,
                            )
                            for index, w in enumerate(chunk)
                        ]
                        shadow_lines = [
                            line_mark + " ".join(shadow_words[index] for index in line)
                            for line in line_indices
                        ]
                    # Staggered keeps inline shaping and spacing; its frontend vertical
                    # offsets are unsupported by a single ASS event.

                    # Animate transition ONLY on sentence entry (active_index == 0) to eliminate blip/flicker
                    is_entry = active_index == 0 or active_transition == "Word Pop"

                    lines.extend(
                        _line_events(
                            active_word.start,
                            active_word.end,
                            line_texts,
                            line_pitches,
                            segment_style,
                            primary,
                            video_width,
                            video_height,
                            segment.noun_position_x
                            if is_noun_pop
                            else segment.position_x,
                            segment.noun_position_y
                            if is_noun_pop
                            else segment.position_y,
                            transition=active_transition,
                            is_entry_frame=is_entry,
                            shadow_lines=shadow_lines,
                            font_dirs=resolved_font_dirs,
                            metallic_effect=segment_style.metallic_effect,
                        )
                    )

                    for w in chunk:
                        if w.position_x is not None and w.position_y is not None:
                            word_is_active = w.start <= active_word.start < w.end
                            standalone_text = _format_word_text(
                                w,
                                is_active=word_is_active,
                                word_index=chunk.index(w),
                                word_count=len(chunk),
                                style=segment_style,
                                scale_factor=scale_factor,
                                hide_if_custom_moved=False,
                                font_dirs=resolved_font_dirs,
                            )
                            standalone_shadow = None
                            if segment_style.text_shadow:
                                standalone_shadow = _format_word_text(
                                    w,
                                    is_active=word_is_active,
                                    word_index=chunk.index(w),
                                    word_count=len(chunk),
                                    style=segment_style,
                                    scale_factor=scale_factor,
                                    hide_if_custom_moved=False,
                                    shadow_only=True,
                                    font_dirs=resolved_font_dirs,
                                )
                            if segment_style.metallic_effect:
                                standalone_pitch = _line_pitch(
                                    [w], [1.0], segment_style, scale_factor
                                )
                                lines.extend(
                                    _line_events(
                                        active_word.start,
                                        active_word.end,
                                        [line_mark + standalone_text],
                                        [standalone_pitch],
                                        segment_style,
                                        primary,
                                        video_width,
                                        video_height,
                                        w.position_x,
                                        w.position_y,
                                        transition=active_transition,
                                        is_entry_frame=is_entry,
                                        shadow_lines=(
                                            [line_mark + standalone_shadow]
                                            if standalone_shadow is not None
                                            else None
                                        ),
                                        font_dirs=resolved_font_dirs,
                                        metallic_effect=True,
                                    )
                                )
                                continue
                            if standalone_shadow is not None:
                                lines.append(
                                    _dialogue(
                                        active_word.start,
                                        active_word.end,
                                        standalone_shadow,
                                        segment_style,
                                        primary,
                                        video_width,
                                        video_height,
                                        w.position_x,
                                        w.position_y,
                                        shadow_only=True,
                                        font_dirs=resolved_font_dirs,
                                    )
                                )
                            lines.append(
                                _dialogue(
                                    active_word.start,
                                    active_word.end,
                                    standalone_text,
                                    segment_style,
                                    primary,
                                    video_width,
                                    video_height,
                                    w.position_x,
                                    w.position_y,
                                    transition=active_transition,
                                    is_entry_frame=is_entry,
                                    font_dirs=resolved_font_dirs,
                                )
                            )
        else:
            is_rtl = _caption_direction(segment_style, segment.text) == "rtl"
            line_mark = _direction_mark(is_rtl)
            source_lines = segment.text.replace("\r", "").split("\n")
            plain_lines = [
                line_mark + _ass_text(_display_text(line, segment_style.text_case)) for line in source_lines
            ]
            pitch = _line_pitch([None], [1.0], segment_style, scale_factor)
            lines.extend(
                _line_events(
                    segment.start,
                    segment.end,
                    plain_lines,
                    [pitch] * len(plain_lines),
                    segment_style,
                    primary,
                    video_width,
                    video_height,
                    segment.position_x,
                    segment.position_y,
                    transition=active_transition,
                    is_entry_frame=True,
                    shadow_lines=plain_lines if segment_style.text_shadow else None,
                    font_dirs=resolved_font_dirs,
                    metallic_effect=segment_style.metallic_effect,
                )
            )

    return "\n".join(lines) + "\n"


def _filter_path(path: Path) -> str:
    return str(path).replace("\\", "/").replace(":", r"\:")


def _stream_rotation(stream: dict) -> float:
    """Clockwise display rotation (degrees) recorded in a video stream, 0 when absent.

    Phones store e.g. 1920x1080 frames plus a rotation flag; players and ffmpeg (which
    auto-rotates by default) show them as 1080x1920.
    """
    for side_data in stream.get("side_data_list") or []:
        if isinstance(side_data, dict) and side_data.get("rotation") is not None:
            try:
                return float(side_data["rotation"])
            except (TypeError, ValueError):
                continue
    tags = stream.get("tags") or {}
    try:
        return float(tags.get("rotate", 0))
    except (TypeError, ValueError):
        return 0.0


def display_dimensions(stream: dict) -> tuple[int, int]:
    """Frame size as displayed (and as ffmpeg filters see it after auto-rotation)."""
    width = int(stream["width"])
    height = int(stream["height"])
    if round(_stream_rotation(stream) / 90.0) % 2 != 0:
        width, height = height, width
    return width, height


def probe_video_dimensions(
    input_path: Path,
    ffprobe_binary: str = "ffprobe",
) -> tuple[int, int]:
    """Displayed (rotation-corrected) width and height of the first video stream.

    This is the size the editor preview shows and the size of the frames libass renders on,
    so it - not the coded size - is the canvas for caption positions and font scaling.
    """
    if not input_path.is_file():
        raise VideoExportError("Source video file is missing")
    if input_path.stat().st_size == 0:
        raise VideoExportError("Source video file is empty")

    try:
        result = subprocess.run(
            [
                ffprobe_binary,
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height:stream_side_data=rotation:stream_tags=rotate",
                "-of",
                "json",
                str(input_path),
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=30,
        )
        payload = json.loads(result.stdout)
        streams = payload.get("streams") if isinstance(payload, dict) else None
        if not streams:
            raise ValueError("ffprobe returned no video streams")
        width, height = display_dimensions(streams[0])
    except (FileNotFoundError, subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError, KeyError, json.JSONDecodeError, TypeError) as exc:
        raise VideoExportError("Unable to read video dimensions") from exc
    if width <= 0 or height <= 0:
        raise VideoExportError("Video dimensions are invalid")
    return width, height


# The default 720p export retains the existing shorter-side cap. Smaller sources are not
# enlarged, and output dimensions stay even for libx264.
EXPORT_MAX_SHORT_SIDE = 720
# FFmpeg otherwise starts threads for every core of the host machine, even when the container
# may use only a fraction of one, and each thread buffers frames. On a 512 MB instance that
# can exhaust the memory, which restarts the server in the middle of the export.
EXPORT_FFMPEG_THREADS = 1


def _resolution_filter(quality: str) -> str | None:
    if quality == "original":
        return None
    short_side = {
        "480p": 480,
        "720p": EXPORT_MAX_SHORT_SIDE,
        "1080p": 1080,
    }[quality]
    return (
        "scale="
        f"w='if(gt(iw,ih),-2,trunc(min({short_side},iw)/2)*2)':"
        f"h='if(gt(iw,ih),trunc(min({short_side},ih)/2)*2,-2)'"
    )


EXPORT_TIMEOUT_SECONDS = 3600


def _probe_duration_seconds(input_path: Path, ffprobe_binary: str) -> float | None:
    """Video length for the progress display. A failure only means no percentage is shown."""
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
                str(input_path),
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=30,
        )
        duration = float(result.stdout.strip())
    except (OSError, subprocess.SubprocessError, ValueError):
        logger.warning("Could not read the video length for export progress", exc_info=True)
        return None
    return duration if math.isfinite(duration) and duration > 0 else None


def _run_ffmpeg_with_progress(
    ffmpeg_args: Sequence[str],
    duration: float,
    on_progress: Callable[[float], None],
) -> None:
    """Run FFmpeg and report the rendered fraction (0 to 1) while it works.

    Raises the same exceptions as ``subprocess.run(..., check=True, timeout=...)``.
    """
    # "-progress" writes key=value lines to stdout. Errors go to a file, because an unread
    # stderr pipe could fill up and block FFmpeg.
    args = [ffmpeg_args[0], "-nostats", "-progress", "pipe:1", *ffmpeg_args[1:]]
    timed_out = threading.Event()
    with tempfile.TemporaryFile() as error_file:
        with subprocess.Popen(
            args,
            stdout=subprocess.PIPE,
            stderr=error_file,
            text=True,
            encoding="utf-8",
            errors="replace",
        ) as process:

            def stop_on_timeout() -> None:
                timed_out.set()
                process.kill()

            timer = threading.Timer(EXPORT_TIMEOUT_SECONDS, stop_on_timeout)
            timer.daemon = True
            timer.start()
            try:
                assert process.stdout is not None
                for line in process.stdout:
                    key, _, value = line.strip().partition("=")
                    if key != "out_time_us" or not value.lstrip("-").isdigit():
                        continue
                    on_progress(max(0.0, min(1.0, int(value) / 1_000_000 / duration)))
                return_code = process.wait()
            except BaseException:
                process.kill()
                raise
            finally:
                timer.cancel()
        if timed_out.is_set():
            raise subprocess.TimeoutExpired(args, EXPORT_TIMEOUT_SECONDS)
        if return_code != 0:
            error_file.seek(0)
            stderr = error_file.read().decode("utf-8", errors="replace")
            raise subprocess.CalledProcessError(return_code, args, stderr=stderr)


def render_captioned_video(
    input_path: Path,
    ass_path: Path | None,
    output_path: Path,
    ffmpeg_binary: str = "ffmpeg",
    fonts_dir: Path | None = None,
    export_settings: ExportSettings | None = None,
    on_progress: Callable[[float], None] | None = None,
    ffprobe_binary: str = "ffprobe",
) -> None:
    """Render the video. ``on_progress`` receives the finished fraction (0 to 1)."""
    selected_settings = export_settings or ExportSettings()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg_args = [
        ffmpeg_binary,
        "-hide_banner",
        "-loglevel",
        "error",
        "-filter_threads",
        str(EXPORT_FFMPEG_THREADS),
        "-threads",
        str(EXPORT_FFMPEG_THREADS),
        "-i",
        str(input_path),
    ]
    # Scale and frame-rate conversion happen before subtitles so captions use output frames.
    video_filters = []
    resolution_filter = _resolution_filter(selected_settings.quality)
    if resolution_filter:
        video_filters.append(resolution_filter)
    if selected_settings.frame_rate != "original":
        video_filters.append(f"fps={selected_settings.frame_rate}")
    if ass_path is not None:
        resolved_fonts_dir = fonts_dir or ass_path.parent / "fonts"
        if not resolved_fonts_dir.is_dir() and _PACKAGED_FONTS_DIR.is_dir():
            resolved_fonts_dir = _PACKAGED_FONTS_DIR
        subtitle_filter = f"ass=filename='{_filter_path(ass_path)}'"
        if resolved_fonts_dir.is_dir():
            subtitle_filter += f":fontsdir='{_filter_path(resolved_fonts_dir)}'"
        video_filters.append(subtitle_filter)
    if video_filters:
        ffmpeg_args.extend(["-vf", ",".join(video_filters)])
    crf = 18 if selected_settings.file_size == "best_quality" else 26
    ffmpeg_args.extend(
        [
            "-map",
            "0:v:0",
            "-map",
            "0:a?",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            str(crf),
            "-threads",
            str(EXPORT_FFMPEG_THREADS),
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            "-y",
            str(output_path),
        ]
    )
    duration = _probe_duration_seconds(input_path, ffprobe_binary) if on_progress else None
    try:
        if on_progress is not None and duration is not None:
            _run_ffmpeg_with_progress(ffmpeg_args, duration, on_progress)
        else:
            subprocess.run(
                ffmpeg_args,
                check=True,
                capture_output=True,
                text=True,
                timeout=EXPORT_TIMEOUT_SECONDS,
            )
    except FileNotFoundError as exc:
        raise VideoExportError("FFmpeg is not installed or configured") from exc
    except subprocess.TimeoutExpired as exc:
        raise VideoExportError("Captioned video export timed out") from exc
    except subprocess.CalledProcessError as exc:
        detail = (exc.stderr or "").strip()
        raise VideoExportError(f"Captioned video export failed{': ' + detail if detail else ''}") from exc
    if not output_path.is_file() or output_path.stat().st_size == 0:
        raise VideoExportError("Captioned video export produced no output")