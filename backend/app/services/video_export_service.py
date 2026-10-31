from __future__ import annotations

import math
import re
import subprocess
from pathlib import Path
from typing import Iterable

from app.schemas.video import CaptionExportStyle, ExportCaptionSegment, ExportCaptionWord

_HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
_FONT_NAMES = {
    "sans-serif": "Arial",
    "serif": "Times New Roman",
    "monospace": "Courier New",
    "'Courier New', Courier, monospace": "Courier New",
    "Anton": "Anton",
}


class VideoExportError(RuntimeError):
    """Raised when a captioned video cannot be rendered."""


_TIMING_EPSILON = 0.001
_TRANSITION_MS = 180


def _is_rtl_text(value: str) -> bool:
    return any("\u0590" <= char <= "\u08ff" for char in value)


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


def _ass_text(value: str) -> str:
    return value.replace("\\", r"\\").replace("{", r"\{").replace("}", r"\}").replace("\r", "").replace("\n", r"\N")


def _display_text(value: str, text_case: str) -> str:
    if text_case == "uppercase":
        return value.upper()
    if text_case == "lowercase":
        return value.lower()
    return value


def _font_name(font_family: str, font_weight: int) -> str:
    base_name = _FONT_NAMES.get(font_family, "Arial")
    if font_weight >= 800 and base_name == "Arial":
        return "Arial Black"
    if font_weight >= 600 and base_name in {"Arial", "Times New Roman", "Courier New"}:
        return f"{base_name} Bold"
    return base_name


def _get_transition_override(transition: str | None, x: int, y: int, video_width: int, video_height: int, is_entry_frame: bool) -> str:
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

    if transition == "Slide L/R":
        if is_entry_frame:
            start_x = max(0, x - int(video_width * 0.15))
            return f"\\move({start_x}, {y}, {x}, {y}, 0, 180)"
        return ""

    if transition == "Slide U/D":
        if is_entry_frame:
            start_y = min(video_height, y + int(video_height * 0.08))
            return f"\\move({x}, {start_y}, {x}, {y}, 0, 180)"
        return ""

    return ""


def _format_word_text(
    word: ExportCaptionWord,
    is_active: bool,
    style: CaptionExportStyle,
    scale_factor: float,
    hide_if_custom_moved: bool = False,
) -> str:
    """Formats individual word with exact font, size, and highlight colors matched to Frontend UI."""
    has_custom_pos = word.position_x is not None and word.position_y is not None

    if hide_if_custom_moved and has_custom_pos:
        return r"{\1a&HFF&\2a&HFF&\3a&HFF&\4a&HFF&}" + _ass_text(_display_text(word.word, style.text_case))

    text = _ass_text(_display_text(word.word, style.text_case))
    f_family = word.font_family or style.font_family
    f_weight = word.font_weight if word.font_weight is not None else style.font_weight
    f_name = _font_name(f_family, f_weight)

    base_size = word.text_size if word.text_size is not None else style.text_size
    t_size = base_size * scale_factor

    if word.color:
        color = _ass_color(word.color)
    else:
        color = _ass_color(style.emphasis_color if is_active else style.primary_color)

    bold = -1 if f_weight >= 600 else 0
    override = f"\\fn{f_name}\\fs{t_size:.2f}\\b{bold}\\1c{color}\\1a&H00&"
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
) -> str:
    alignment = 5

    requested_x = style.caption_position_x if position_x is None else position_x
    requested_y = style.caption_position_y if position_y is None else position_y

    font_name = _font_name(style.font_family, style.font_weight)
    bold = -1 if style.font_weight >= 600 else 0

    scale_factor = video_height / 1080.0
    font_size = style.text_size * scale_factor

    x_percent = max(0.0, min(100.0, requested_x))
    y_percent = max(0.0, min(100.0, requested_y))

    x = round((x_percent / 100.0) * video_width)
    y = round((y_percent / 100.0) * video_height)
    letter_spacing = style.letter_spacing * scale_factor

    transition_tag = _get_transition_override(transition, x, y, video_width, video_height, is_entry_frame)
    
    # \move tag strictly used without \pos tag during entrance frame
    if r"\move(" in transition_tag:
        pos_tag = ""
    else:
        pos_tag = f"\\pos({x},{y})"

    override = f"{{\\an{alignment}{pos_tag}{transition_tag}\\fn{font_name}\\fs{font_size:.2f}\\fsp{letter_spacing:.2f}\\b{bold}\\1c{color}}}"
    return f"Dialogue: 0,{_ass_time(start)},{_ass_time(end)},Default,,0,0,0,,{override}{text}"


def build_ass(
    captions: Iterable[ExportCaptionSegment],
    style: CaptionExportStyle,
    video_width: int,
    video_height: int,
) -> str:
    default_font = _font_name(style.font_family, style.font_weight)
    scale_factor = video_height / 1080.0
    default_font_size = style.text_size * scale_factor
    default_bold = -1 if style.font_weight >= 600 else 0
    default_primary = _ass_color(style.primary_color)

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
        f"Style: Default,{default_font},{default_font_size:.2f},{default_primary},{default_primary},&H00000000,&H99000000,{default_bold},0,0,0,100,100,{style.letter_spacing * scale_factor:.2f},0,1,0,0,5,10,10,10,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    primary = _ass_color(style.primary_color)

    ordered_captions = sorted(captions, key=lambda item: (item.start, item.end))
    for segment in ordered_captions:
        if not math.isfinite(segment.start) or not math.isfinite(segment.end) or segment.end <= segment.start:
            raise VideoExportError("Caption timing is invalid")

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
            for chunk_start in range(0, len(words), style.words_per_page):
                chunk = words[chunk_start : chunk_start + style.words_per_page]

                for active_index, active_word in enumerate(chunk):
                    highlighted = [
                        _format_word_text(
                            w,
                            index == active_index,
                            style,
                            scale_factor,
                            hide_if_custom_moved=True,
                        )
                        for index, w in enumerate(chunk)
                    ]

                    if _is_rtl_text(" ".join(w.word for w in chunk)):
                        line_text = "\u200f" + " ".join(reversed(highlighted))
                    else:
                        line_text = " ".join(highlighted)

                    # Animate transition ONLY on sentence entry (active_index == 0) to eliminate blip/flicker
                    is_entry = (active_index == 0)

                    lines.append(
                        _dialogue(
                            active_word.start,
                            active_word.end,
                            line_text,
                            style,
                            primary,
                            video_width,
                            video_height,
                            segment.position_x,
                            segment.position_y,
                            transition=active_transition,
                            is_entry_frame=is_entry,
                        )
                    )

                    for w in chunk:
                        if w.position_x is not None and w.position_y is not None:
                            word_is_active = w.start <= active_word.end and w.end >= active_word.start
                            standalone_text = _format_word_text(
                                w,
                                is_active=word_is_active,
                                style=style,
                                scale_factor=scale_factor,
                                hide_if_custom_moved=False,
                            )
                            lines.append(
                                _dialogue(
                                    active_word.start,
                                    active_word.end,
                                    standalone_text,
                                    style,
                                    primary,
                                    video_width,
                                    video_height,
                                    w.position_x,
                                    w.position_y,
                                    transition=active_transition,
                                    is_entry_frame=is_entry,
                                )
                            )
        else:
            lines.append(
                _dialogue(
                    segment.start,
                    segment.end,
                    ("\u200f" if _is_rtl_text(segment.text) else "")
                    + _ass_text(_display_text(segment.text, style.text_case)),
                    style,
                    primary,
                    video_width,
                    video_height,
                    segment.position_x,
                    segment.position_y,
                    transition=active_transition,
                    is_entry_frame=True,
                )
            )

    return "\n".join(lines) + "\n"


def _filter_path(path: Path) -> str:
    return str(path).replace("\\", "/").replace(":", r"\:")


def probe_video_dimensions(
    input_path: Path,
    ffprobe_binary: str = "ffprobe",
) -> tuple[int, int]:
    try:
        result = subprocess.run(
            [
                ffprobe_binary,
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height",
                "-of",
                "csv=p=0:s=x",
                str(input_path),
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=30,
        )
        width, height = (int(value) for value in result.stdout.strip().split("x", 1))
    except (FileNotFoundError, subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError) as exc:
        raise VideoExportError("Unable to read video dimensions") from exc
    if width <= 0 or height <= 0:
        raise VideoExportError("Video dimensions are invalid")
    return width, height


def render_captioned_video(
    input_path: Path,
    ass_path: Path,
    output_path: Path,
    ffmpeg_binary: str = "ffmpeg",
) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        subprocess.run(
            [
                ffmpeg_binary,
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                str(input_path),
                "-vf",
                f"ass=filename='{_filter_path(ass_path)}'",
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
            ],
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