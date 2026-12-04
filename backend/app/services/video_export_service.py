from __future__ import annotations

import json
import logging
import math
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Iterable, Sequence

from app.schemas.video import CaptionExportStyle, ExportCaptionSegment, ExportCaptionWord
from app.services.font_metrics import cell_height_ratio, libass_font_size

logger = logging.getLogger(__name__)

_HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
_SAFE_FONT_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,127}$")
_FONT_NAMES = {
    "sans-serif": "Arial",
    "serif": "Times New Roman",
    "monospace": "Courier New",
    "'Courier New', Courier, monospace": "Courier New",
    "Anton": "Anton",
    "Noto Sans Arabic": "Noto Sans Arabic",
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


_TIMING_EPSILON = 0.001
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
#   * Positions are percentages (0-100) of the *displayed* video frame.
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

# Fonts the editor offers that are not redistributable; fontconfig (and therefore libass)
# silently substitutes these metric-compatible faces on Linux. We resolve the substitution
# ourselves so the size calibration is computed from the font libass will really draw.
_METRIC_COMPATIBLE_FONTS = {
    "Arial": "Liberation Sans",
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


def prepare_fonts_dir(work_dir: Path, custom_fonts_dir: Path | None) -> Path | None:
    """One flat font directory holding the user's custom font *and* the packaged fonts.

    ffmpeg's ``fontsdir`` accepts a single directory. Passing only the custom font's directory
    hides every packaged font (per-word font overrides would silently fall back), and passing
    only the packaged directory hides the custom font. The same directory must be given to
    ``build_ass`` so size calibration reads the exact files libass loads.

    Returns ``None`` when there is no custom font (callers keep the packaged directory).
    """
    if custom_fonts_dir is None or not custom_fonts_dir.is_dir():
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
    for source_dir in (custom_fonts_dir, _PACKAGED_FONTS_DIR):
        if not source_dir.is_dir():
            continue
        for source in sorted(source_dir.rglob("*")):
            if source.is_file() and source.suffix.lower() in suffixes:
                place(source)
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


def _render_style(style: CaptionExportStyle, text: str) -> CaptionExportStyle:
    if _caption_direction(style, text) == "rtl" and style.font_family in {"sans-serif", "Arial", "Arial Bold"}:
        return style.model_copy(update={"font_family": "Noto Sans Arabic"})
    return style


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
) -> str:
    """Formats individual word with exact font, size, and highlight colors matched to Frontend UI."""
    has_custom_pos = word.position_x is not None and word.position_y is not None
    displayed_word = _ass_text(_display_text(word.word, style.text_case))

    if hide_if_custom_moved and has_custom_pos:
        return r"{\1a&HFF&\2a&HFF&\3a&HFF&\4a&HFF&}" + displayed_word

    text = displayed_word
    f_family = word.font_family or style.font_family
    f_weight = word.font_weight if word.font_weight is not None else style.font_weight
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
    t_size = libass_font_size(base_size * scale_factor, f_name, bold=bold == -1, font_dirs=font_dirs)
    scale_tag = f"\\fscx{visual_scale * 100:.0f}\\fscy{visual_scale * 100:.0f}" if visual_scale != 1 else ""
    if shadow_only:
        shadow_color = _ass_color(style.shadow_color)
        blur_tag = f"\\blur{style.shadow_blur:.2f}" if style.shadow_blur > 0 else ""
        override = (
            f"\\fn{f_name}\\fs{t_size:.2f}\\b{bold}\\1c{shadow_color}"
            f"\\1a&H00&\\3a&HFF&\\4a&HFF&{scale_tag}{blur_tag}"
        )
    else:
        override = f"\\fn{f_name}\\fs{t_size:.2f}\\b{bold}\\1c{color}\\1a&H00&{scale_tag}"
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
    font_size = libass_font_size(
        style.text_size * scale_factor, font_name, bold=bold == -1, font_dirs=font_dirs
    )

    x_percent = max(0.0, min(100.0, requested_x))
    y_percent = max(0.0, min(100.0, requested_y))

    # Sub-pixel precision: rounding each line to whole pixels would let line spacing drift.
    x = round((x_percent / 100.0) * video_width, 2)
    y = round((y_percent / 100.0) * video_height + y_offset, 2)
    letter_spacing = style.letter_spacing * scale_factor

    transition_tag = _get_transition_override(transition, x, y, video_width, video_height, is_entry_frame)
    
    # \move tag strictly used without \pos tag during entrance frame
    if r"\move(" in transition_tag:
        pos_tag = ""
    else:
        pos_tag = f"\\pos({_num(x)},{_num(y)})"

    background_alpha = round(255 * (1 - style.background_opacity / 100))
    if shadow_only:
        override = (
            f"{{\\an{alignment}{pos_tag}\\fn{font_name}\\fs{font_size:.2f}"
            f"\\fsp{letter_spacing:.2f}\\b{bold}\\1c{_ass_color(style.shadow_color)}"
            f"\\1a&H00&\\3a&HFF&\\4a&HFF&\\shad2.00\\blur{style.shadow_blur:.2f}}}"
        )
        return f"Dialogue: 0,{_ass_time(start)},{_ass_time(end)},Default,,0,0,0,,{override}{text}"
    background_tag = (
        f"\\4c{_ass_color_with_alpha(style.background_color, background_alpha)}"
        if style.background_opacity > 0
        else "\\4a&HFF&"
    )
    override = (
        f"{{\\an{alignment}{pos_tag}{transition_tag}\\fn{font_name}"
        f"\\fs{font_size:.2f}\\fsp{letter_spacing:.2f}\\b{bold}\\1c{color}"
        f"\\3c{_ass_color(style.outline_color)}\\bord{style.outline_width:.2f}"
        f"{background_tag}\\shad0.00\\blur0}}"
    )
    return f"Dialogue: 1,{_ass_time(start)},{_ass_time(end)},Default,,0,0,0,,{override}{text}"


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
) -> list[str]:
    """Dialogue events for one caption block: every line is its own event.

    Line ``i`` sits ``line_height * font_px`` below line ``i - 1`` and the stack is centred on
    the caption's (x, y) anchor - the same box model the editor preview uses.
    """
    events: list[str] = []
    offsets = _line_centres(line_pitches)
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
                    y_offset=offsets[index],
                )
            )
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
                y_offset=offsets[index],
            )
        )
    return events


def build_ass(
    captions: Iterable[ExportCaptionSegment],
    style: CaptionExportStyle,
    video_width: int,
    video_height: int,
    font_dirs: Sequence[Path] | None = None,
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
    default_font_size = libass_font_size(
        style.text_size * scale_factor, default_font, bold=default_bold == -1, font_dirs=resolved_font_dirs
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

        segment_style = _render_style(style, segment.text)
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

        if words:
            for chunk_start in range(0, len(words), segment_style.words_per_page):
                chunk = words[chunk_start : chunk_start + segment_style.words_per_page]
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
                            segment.position_x,
                            segment.position_y,
                            transition=active_transition,
                            is_entry_frame=is_entry,
                            shadow_lines=shadow_lines,
                            font_dirs=resolved_font_dirs,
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


def render_captioned_video(
    input_path: Path,
    ass_path: Path | None,
    output_path: Path,
    ffmpeg_binary: str = "ffmpeg",
    fonts_dir: Path | None = None,
) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    ffmpeg_args = [
        ffmpeg_binary,
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(input_path),
    ]
    if ass_path is not None:
        resolved_fonts_dir = fonts_dir or ass_path.parent / "fonts"
        if not resolved_fonts_dir.is_dir() and _PACKAGED_FONTS_DIR.is_dir():
            resolved_fonts_dir = _PACKAGED_FONTS_DIR
        subtitle_filter = f"ass=filename='{_filter_path(ass_path)}'"
        if resolved_fonts_dir.is_dir():
            subtitle_filter += f":fontsdir='{_filter_path(resolved_fonts_dir)}'"
        ffmpeg_args.extend(["-vf", subtitle_filter])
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
            "18",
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
    try:
        subprocess.run(
            ffmpeg_args,
            check=True,
            capture_output=True,
            text=True,
            timeout=3600,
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