from __future__ import annotations

import math
import re
import subprocess
from pathlib import Path
from typing import Iterable

from app.schemas.video import CaptionExportStyle, ExportCaptionSegment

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
    base_name = _FONT_NAMES.get(font_family)
    if not base_name:
        raise VideoExportError("Caption font is not supported")
    if font_weight >= 800 and base_name == "Arial":
        return "Arial Black"
    if font_weight >= 600 and base_name in {"Arial", "Times New Roman", "Courier New"}:
        return f"{base_name} Bold"
    return base_name


def _dialogue(
    start: float,
    end: float,
    text: str,
    style: CaptionExportStyle,
    color: str,
    video_width: int,
    video_height: int,
) -> str:
    alignment = {"left": 4, "center": 5, "right": 6}[style.text_align]
    x = round((style.caption_position_x / 100) * video_width)
    y = round((style.caption_position_y / 100) * video_height)
    font_name = _font_name(style.font_family, style.font_weight)
    bold = -1 if style.font_weight >= 600 else 0

    # FIX 1: Font size scaling relative to video height (PlayResY) so font size matches UI editor
    scale_factor = video_height / 1080.0
    font_size = style.text_size * scale_factor
    letter_spacing = style.letter_spacing * scale_factor

    override = f"{{\\an{alignment}\\pos({x},{y})\\fn{font_name}\\fs{font_size:.2f}\\fsp{letter_spacing:.2f}\\b{bold}\\1c{color}}}"
    return f"Dialogue: 0,{_ass_time(start)},{_ass_time(end)},Default,,0,0,0,,{override}{text}"


def build_ass(
    captions: Iterable[ExportCaptionSegment],
    style: CaptionExportStyle,
    video_width: int,
    video_height: int,
) -> str:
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
        "Style: Default,Arial,38,&H00FFFFFF,&H00FFFFFF,&H00000000,&H99000000,0,0,0,0,100,100,0,0,1,2,0,5,10,10,10,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    primary = _ass_color(style.primary_color)
    emphasis = _ass_color(style.emphasis_color)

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
                chunk = words[chunk_start:chunk_start + style.words_per_page]
                labels = [_ass_text(_display_text(word.word, style.text_case)) for word in chunk]
                
                for active_index, word in enumerate(chunk):
                    highlighted = [
                        f"{{\\1c{emphasis if index == active_index else primary}}}{label}"
                        for index, label in enumerate(labels)
                    ]
                    
                    if _is_rtl_text(" ".join(word.word for word in chunk)):
                        line_text = "\u200f" + " ".join(reversed(highlighted))
                    else:
                        line_text = " ".join(highlighted)
                    
                    lines.append(
                        _dialogue(
                            word.start,
                            word.end,
                            line_text,
                            style,
                            primary,
                            video_width,
                            video_height,
                        )
                    )
        else:
            lines.append(
                _dialogue(
                    segment.start,
                    segment.end,
                    (
                        "\u200f"
                        if _is_rtl_text(segment.text)
                        else ""
                    )
                    + _ass_text(_display_text(segment.text, style.text_case)),
                    style,
                    primary,
                    video_width,
                    video_height,
                )
            )
            
    return "\n".join(lines) + "\n"


def _filter_path(path: Path) -> str:
    # The subtitles filter parses ':' itself, so Windows drive separators must be escaped.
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